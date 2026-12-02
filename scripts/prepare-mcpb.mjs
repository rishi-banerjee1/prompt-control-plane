#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [version, stageArg, outputArg] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '') || !stageArg || !outputArg) {
  console.error('Usage: node scripts/prepare-mcpb.mjs <version> <stage-directory> <output-file>');
  process.exit(2);
}

const stage = resolve(stageArg);
const output = resolve(outputArg);
rmSync(stage, { recursive: true, force: true });
rmSync(output, { force: true });
mkdirSync(stage, { recursive: true });

for (const file of ['package.json', 'package-lock.json', 'LICENSE', 'README.md']) {
  cpSync(resolve(root, file), resolve(stage, file));
}
cpSync(resolve(root, 'node_modules'), resolve(stage, 'node_modules'), {
  recursive: true,
  dereference: true,
});

// Local developer caches are not dependencies and must never enter release bundles.
rmSync(resolve(stage, 'node_modules/.cache'), { recursive: true, force: true });

const prune = spawnSync('npm', [
  'prune', '--omit=dev', '--ignore-scripts', '--no-audit', '--offline', '--prefix', stage,
], { cwd: root, stdio: 'inherit' });
if (prune.error) throw prune.error;
if (prune.status !== 0) process.exit(prune.status ?? 1);

const packageJson = JSON.parse(readFileSync(resolve(stage, 'package.json'), 'utf8'));
writeFileSync(resolve(stage, 'package.json'), `${JSON.stringify({
  name: packageJson.name,
  version,
  type: packageJson.type,
  description: packageJson.description,
  license: packageJson.license,
  dependencies: packageJson.dependencies,
}, null, 2)}\n`);
rmSync(resolve(stage, 'package-lock.json'), { force: true });
cpSync(resolve(root, 'dist/src'), resolve(stage, 'dist/src'), { recursive: true });

const manifest = JSON.parse(readFileSync(resolve(root, 'mcpb/manifest.json'), 'utf8'));
manifest.version = version;
writeFileSync(resolve(stage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const archiveEpoch = new Date('1980-01-01T00:00:00Z');
const archiveFiles = [];
const collectFiles = (directory) => {
  for (const name of readdirSync(directory).sort()) {
    const path = resolve(directory, name);
    const info = lstatSync(path);
    if (info.isDirectory()) {
      collectFiles(path);
    } else if (info.isFile()) {
      chmodSync(path, 0o644);
      utimesSync(path, archiveEpoch, archiveEpoch);
      archiveFiles.push(relative(stage, path).split(sep).join('/'));
    }
  }
};
collectFiles(stage);

const zip = spawnSync('zip', [
  '-X', '-q', '-D', output,
  ...archiveFiles.sort(),
], { cwd: stage, stdio: 'inherit', env: { ...process.env, TZ: 'UTC' } });
if (zip.error) throw zip.error;
if (zip.status !== 0) process.exit(zip.status ?? 1);
console.log(`Created ${output}`);
