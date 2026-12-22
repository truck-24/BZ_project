import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const root = process.cwd();
const mediaRoots = ['assets/projects', 'assets/uploads'].map(p => path.join(root, p));
const supported = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const minBytes = 150 * 1024;

function getChangedMedia() {
  const before = process.env.GITHUB_EVENT_BEFORE || '';
  const current = process.env.GITHUB_SHA || 'HEAD';
  if (before && !/^0+$/.test(before)) {
    try {
      return execFileSync('git', ['diff', '--name-only', `${before}..${current}`], { encoding: 'utf8' })
        .split(/\r?\n/).filter(Boolean).map(p => path.join(root, p));
    } catch (error) {
      console.warn('Could not read changed files from Git; scanning media folders instead.', error.message);
    }
  }
  const all = [];
  const walk = directory => {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else all.push(full);
    }
  };
  mediaRoots.forEach(walk);
  return all;
}

async function optimize(file) {
  const ext = path.extname(file).toLowerCase();
  if (!supported.has(ext) || !fs.existsSync(file)) return false;
  const before = fs.statSync(file).size;
  if (before < minBytes) return false;

  const temp = `${file}.optimized.tmp`;
  try {
    const image = sharp(file, { failOn: 'none' });
    const meta = await image.metadata();
    if (meta.pages && meta.pages > 1) return false; // Keep animated images intact.

    let pipeline = image;
    if (ext === '.jpg' || ext === '.jpeg') {
      pipeline = pipeline.jpeg({ quality: 88, mozjpeg: true, progressive: true });
    } else if (ext === '.png') {
      pipeline = pipeline.png({ compressionLevel: 9, adaptiveFiltering: true, palette: false });
    } else if (ext === '.webp') {
      pipeline = pipeline.webp({ quality: 86, effort: 5 });
    }

    await pipeline.toFile(temp);
    const after = fs.statSync(temp).size;
    if (after < before * 0.98) {
      fs.renameSync(temp, file);
      console.log(`${path.relative(root, file)}: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB`);
      return true;
    }
    fs.unlinkSync(temp);
    return false;
  } catch (error) {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
    console.warn(`Skipped ${path.relative(root, file)}: ${error.message}`);
    return false;
  }
}

const files = [...new Set(getChangedMedia())].filter(file => mediaRoots.some(base => file.startsWith(base + path.sep)));
let optimized = 0;
for (const file of files) {
  if (await optimize(file)) optimized += 1;
}
console.log(`Image optimization complete. Optimized ${optimized} file(s).`);
