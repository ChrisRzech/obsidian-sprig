#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function git(args, options = {}) {
  const output = execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: options.quiet ? ['ignore', 'pipe', 'ignore'] : ['inherit', 'pipe', 'inherit'],
  });
  if (!options.quiet && output) stdout.write(output);
  return output.trim();
}

function fail(message) {
  console.error(`Release aborted: ${message}`);
  process.exit(1);
}

function parseVersion(value) {
  if (!VERSION_PATTERN.test(value)) {
    fail(
      `"${value}" is not a supported release version. Use stable MAJOR.MINOR.PATCH (for example, 0.2.0).`,
    );
  }
  return value.split('.').map(Number);
}

function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function readJson(text, file) {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${file} is not valid JSON.`);
  }
}

function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function remoteTagExists(tag) {
  const result = spawnSync(
    'git',
    ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`],
    { cwd: ROOT, encoding: 'utf8' },
  );

  if (result.status === 0) return Boolean(result.stdout.trim());
  if (result.status === 2) return false;

  const error = result.error?.message ?? result.stderr?.trim() ?? 'unknown error';
  fail(`could not check remote tag availability: ${error}`);
}

async function confirm(message) {
  if (!stdin.isTTY || !stdout.isTTY) {
    fail('interactive confirmation is unavailable; rerun in a terminal or pass --yes.');
  }
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const answer = await prompt.question(`${message} [y/N] `);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const assumeYes = args.includes('--yes');
const positional = args.filter((arg) => !arg.startsWith('--'));
const unknownOptions = args.filter(
  (arg) => arg.startsWith('--') && !['--dry-run', '--yes', '--help'].includes(arg),
);
if (unknownOptions.length > 0 || positional.length !== 1) {
  console.log('Usage: npm run release -- <major.minor.patch> [--dry-run] [--yes]');
  process.exit(args.includes('--help') ? 0 : 1);
}

const version = positional[0];
parseVersion(version);

const status = git(['status', '--porcelain', '--untracked-files=all'], { quiet: true });
if (status) fail('the working tree is not clean. Commit, stash, or remove all changes first.');

const branch = git(['branch', '--show-current'], { quiet: true });
if (branch !== 'trunk') {
  fail(
    `the current branch is "${branch || '(detached HEAD)'}"; releases must be prepared from trunk.`,
  );
}

console.log('Fetching remote refs and checking trunk synchronization...');
git(['fetch']);

const divergence = git(['rev-list', '--left-right', '--count', 'HEAD...origin/trunk'], { quiet: true });
if (divergence !== '0\t0' && divergence !== '0 0') {
  fail('local trunk is not exactly synchronized with origin/trunk. Synchronize it and retry.');
}

const [manifestText, packageText, lockText] = await Promise.all([
  readFile(path.join(ROOT, 'manifest.json'), 'utf8'),
  readFile(path.join(ROOT, 'package.json'), 'utf8'),
  readFile(path.join(ROOT, 'package-lock.json'), 'utf8'),
]);
const manifest = readJson(manifestText, 'manifest.json');
const packageJson = readJson(packageText, 'package.json');
const lock = readJson(lockText, 'package-lock.json');
const currentVersions = [manifest.version, packageJson.version, lock.version, lock.packages?.['']?.version];
if (currentVersions.some((value) => !value || value !== currentVersions[0])) {
  fail('manifest.json, package.json, and package-lock.json do not have matching versions.');
}
const currentVersion = currentVersions[0];
parseVersion(currentVersion);
const versionComparison = compareVersions(version, currentVersion);
if (versionComparison < 0) {
  fail(`requested version ${version} must not be less than current version ${currentVersion}.`);
}
const isCurrentVersion = versionComparison === 0;

if (git(['tag', '--list', version], { quiet: true })) fail(`local tag ${version} already exists.`);
if (remoteTagExists(version)) fail(`remote tag ${version} already exists.`);

const updates = isCurrentVersion
  ? []
  : (() => {
      manifest.version = version;
      packageJson.version = version;
      lock.version = version;
      lock.packages[''].version = version;
      return [
        ['manifest.json', serializeJson(manifest)],
        ['package.json', serializeJson(packageJson)],
        ['package-lock.json', serializeJson(lock)],
      ];
    })();

console.log(`\nRelease preview: ${currentVersion} → ${version}`);
console.log(
  isCurrentVersion
    ? 'Files to update: none (the project files already use this version)'
    : 'Files to update: manifest.json, package.json, package-lock.json',
);
console.log(
  isCurrentVersion
    ? 'Commit: none (the release tag will point to the current trunk commit)'
    : `Commit: chore: prepare release ${version}`,
);
console.log(`Annotated tag: ${version}`);
console.log(
  isCurrentVersion
    ? 'Push: the version tag to origin'
    : 'Push: trunk and the version tag to origin (atomic push)',
);
if (dryRun) {
  console.log('\nDry run complete. No files, commits, tags, or remote refs were changed.');
  process.exit(0);
}

if (
  !assumeYes &&
  !(await confirm('\nProceed with this release preparation?'))
) {
  console.log('Cancelled. No files or Git refs were changed.');
  process.exit(0);
}

if (!isCurrentVersion) {
  for (const [file, content] of updates) {
    await writeFile(path.join(ROOT, file), content, 'utf8');
  }

  git(['diff', '--check']);
  git(['add', 'manifest.json', 'package.json', 'package-lock.json']);
  git(['commit', '-m', `chore: prepare release ${version}`]);
}
git(['tag', '-a', version, '-m', version]);

console.log('\nPushing the release tag atomically...');
try {
  const pushArgs = isCurrentVersion
    ? ['push', '--atomic', 'origin', `refs/tags/${version}`]
    : ['push', '--atomic', 'origin', 'trunk', `refs/tags/${version}`];
  git(pushArgs);
} catch {
  console.error(
    isCurrentVersion
      ? '\nThe release tag was created locally, but the push failed.'
      : '\nThe release commit and tag were created locally, but the push failed.',
  );
  console.error('No remote release should have been triggered. Inspect the local branch and tag before retrying.');
  process.exit(1);
}

console.log(`\nRelease ${version} was tagged and pushed successfully.`);
console.log(
  'GitHub Actions: https://github.com/ChrisRzech/sprig/actions/workflows/release.yml',
);
