// Writes `latest.json`, the feed the desktop app's updater reads from
// releases/latest/download/latest.json (docs/release-checklist.md §4). Each platform entry points
// at this release's update file and carries its signature (the `.sig` the build made with the
// update key). Run by .github/workflows/release.yml in the release folder:
//
//   node scripts/updater-manifest.mjs <release-dir> <version> <tag> <notes.md>
//
// Without any signatures (no update key) it writes nothing: that release can't be installed
// by the updater, and the workflow carries the previous release's feed forward instead.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, version, tag, notesFile] = process.argv.slice(2);
if (!dir || !version || !tag) {
  console.error('usage: updater-manifest.mjs <release-dir> <version> <tag> [notes.md]');
  process.exit(2);
}
const repository = process.env.GITHUB_REPOSITORY ?? 'KhanAmaan55/pigeon';
const base = `https://github.com/${repository}/releases/download/${tag}`;

// The updater looks for `{os}-{arch}-{installer}`, then `{os}-{arch}`.
const FILES = {
  'darwin-aarch64': 'Pigeon-macOS-universal.app.tar.gz',
  'darwin-x86_64': 'Pigeon-macOS-universal.app.tar.gz',
  'windows-x86_64': 'Pigeon-Windows-x64-setup.exe',
  'windows-x86_64-nsis': 'Pigeon-Windows-x64-setup.exe',
  'windows-x86_64-msi': 'Pigeon-Windows-x64.msi',
  'linux-x86_64': 'Pigeon-Linux-x86_64.AppImage',
  'linux-x86_64-appimage': 'Pigeon-Linux-x86_64.AppImage',
  'linux-x86_64-deb': 'Pigeon-Linux-amd64.deb',
};

const platforms = {};
for (const [platform, file] of Object.entries(FILES)) {
  const signature = join(dir, `${file}.sig`);
  if (!existsSync(join(dir, file)) || !existsSync(signature)) continue;
  platforms[platform] = {
    signature: readFileSync(signature, 'utf8').trim(),
    url: `${base}/${file}`,
  };
}

if (Object.keys(platforms).length === 0) {
  console.log('No update signatures: not writing latest.json (the update key is not set).');
  process.exit(0);
}

const manifest = {
  version,
  notes: notesFile && existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : '',
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync(join(dir, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote latest.json for ${version}: ${Object.keys(platforms).join(', ')}.`);
