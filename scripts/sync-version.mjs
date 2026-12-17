import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const extensionDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  throw new Error('Expected a stable semantic version in MAJOR.MINOR.PATCH format.');
}

const manifestPath = path.join(extensionDir, 'manifest.json');
const packagePath = path.join(extensionDir, 'package.json');
const lockPath = path.join(extensionDir, 'package-lock.json');
const [manifestSource, packageJson, packageLock] = await Promise.all([
  readFile(manifestPath, 'utf8'),
  readJson(packagePath),
  readJson(lockPath),
]);
JSON.parse(manifestSource);

if (!packageLock.packages?.['']) {
  throw new Error('package-lock.json is missing its root package entry.');
}

packageJson.version = version;
packageLock.version = version;
packageLock.packages[''].version = version;

const manifestVersionField = /("version"\s*:\s*")[^\"]+(\")/;
if (!manifestVersionField.test(manifestSource)) {
  throw new Error('manifest.json is missing its root version field.');
}
const updatedManifest = manifestSource.replace(manifestVersionField, `$1${version}$2`);

await Promise.all([
  writeFile(manifestPath, updatedManifest),
  writeJson(packagePath, packageJson),
  writeJson(lockPath, packageLock),
]);

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}
