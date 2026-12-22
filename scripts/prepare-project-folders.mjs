import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dataRoot = path.join(root, 'data');
const projectRoot = path.join(root, 'assets', 'projects');
const dataFiles = [
  'case_studies.json',
  'url_items.json',
  'iframe_items.json',
];
const folderNames = ['thumbnail', 'images', 'videos', 'music'];
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Fail closed: never clean media if any source list is missing or malformed.
const activeSlugs = new Set();
for (const filename of dataFiles) {
  const file = path.join(dataRoot, filename);
  if (!fs.existsSync(file)) {
    throw new Error(`Missing ${path.relative(root, file)}. Cleanup aborted to protect project media.`);
  }

  let records;
  try {
    records = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON in ${path.relative(root, file)}. Cleanup aborted: ${error.message}`);
  }
  if (!Array.isArray(records)) {
    throw new Error(`${path.relative(root, file)} must contain a JSON array. Cleanup aborted.`);
  }

  for (const [index, record] of records.entries()) {
    const slug = String(record?.slug || '').trim();
    if (!slugPattern.test(slug)) {
      throw new Error(`Invalid or missing slug in ${filename} at item ${index + 1}. Cleanup aborted.`);
    }
    if (activeSlugs.has(slug)) {
      throw new Error(`Duplicate project slug "${slug}" across project lists. Cleanup aborted.`);
    }
    activeSlugs.add(slug);
  }
}

fs.mkdirSync(projectRoot, { recursive: true });
let created = 0;
let removed = 0;

// Create the standard media folders for every currently configured project.
for (const slug of activeSlugs) {
  for (const folder of folderNames) {
    const directory = path.join(projectRoot, slug, folder);
    fs.mkdirSync(directory, { recursive: true });
    const keepFile = path.join(directory, '.gitkeep');
    if (!fs.existsSync(keepFile)) {
      fs.writeFileSync(keepFile, '');
      created += 1;
    }
  }
}

// Remove only safe, direct-child project folders whose slug no longer exists
// in any of the three CMS project collections. Shared/global uploads are untouched.
for (const entry of fs.readdirSync(projectRoot, { withFileTypes: true })) {
  if (!entry.isDirectory() || !slugPattern.test(entry.name)) continue;
  if (activeSlugs.has(entry.name)) continue;

  fs.rmSync(path.join(projectRoot, entry.name), { recursive: true, force: true });
  console.log(`Removed orphaned project media folder: ${entry.name}`);
  removed += 1;
}

console.log(`Project media sync complete: ${activeSlugs.size} active project(s), ${created} folder marker(s) created, ${removed} orphaned project folder(s) removed.`);
