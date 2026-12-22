import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dataFiles = [
  'data/case_studies.json',
  'data/url_items.json',
  'data/iframe_items.json',
];
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const publicPrefix = '/assets/projects/';
let moved = 0;
let changed = 0;

function safeRepoPath(publicPath) {
  if (typeof publicPath !== 'string' || !publicPath.startsWith(publicPrefix)) return null;
  const relative = publicPath.replace(/^\/+/, '');
  const absolute = path.resolve(root, relative);
  const allowedRoot = path.resolve(root, 'assets', 'projects') + path.sep;
  if (!absolute.startsWith(allowedRoot)) return null;
  return absolute;
}

for (const filename of dataFiles) {
  const fullPath = path.join(root, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing ${filename}; thumbnail organization aborted to avoid partial updates.`);
  }

  let records;
  try {
    records = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON in ${filename}: ${error.message}`);
  }
  if (!Array.isArray(records)) throw new Error(`${filename} must contain a JSON array.`);

  let fileChanged = false;
  for (const [index, record] of records.entries()) {
    if (!record || typeof record !== 'object') continue;
    const slug = String(record.slug || '').trim();
    if (!slugPattern.test(slug)) {
      throw new Error(`Invalid slug in ${filename} at item ${index + 1}; thumbnail organization aborted.`);
    }

    const source = safeRepoPath(record.thumbnail);
    if (!source || !fs.existsSync(source)) continue;

    const destinationDir = path.join(root, 'assets', 'projects', slug, 'thumbnail');
    fs.mkdirSync(destinationDir, { recursive: true });
    let destination = path.join(destinationDir, path.basename(source));

    // Avoid overwriting an unrelated file with the same name.
    if (path.resolve(source) !== path.resolve(destination) && fs.existsSync(destination)) {
      const ext = path.extname(destination);
      const base = path.basename(destination, ext);
      let suffix = 2;
      while (fs.existsSync(path.join(destinationDir, `${base}-${suffix}${ext}`))) suffix += 1;
      destination = path.join(destinationDir, `${base}-${suffix}${ext}`);
    }

    if (path.resolve(source) === path.resolve(destination)) continue;
    fs.renameSync(source, destination);
    record.thumbnail = `/${path.relative(root, destination).split(path.sep).join('/')}`;
    fileChanged = true;
    moved += 1;
  }

  if (fileChanged) {
    fs.writeFileSync(fullPath, `${JSON.stringify(records, null, 2)}\n`);
    changed += 1;
  }
}

console.log(`Thumbnail organization complete: ${moved} thumbnail(s) moved, ${changed} JSON file(s) updated.`);
