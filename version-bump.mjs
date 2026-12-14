import fs from 'fs';

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const [major, minor, patch] = manifest.version.split('.').map(Number);
const nextVersion = `${major}.${minor}.${patch + 1}`;

manifest.version = nextVersion;
packageJson.version = nextVersion;

fs.writeFileSync('manifest.json', JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync('package.json', JSON.stringify(packageJson, null, 2) + '\n');

console.log(`Sprig version updated to ${nextVersion}`);
