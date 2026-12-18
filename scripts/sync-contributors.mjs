// Copies the repository's contributors from GitHub into the list Settings → About shows
// (packages/ui/src/features/settings/contributors.json), so the app credits them without ever
// contacting GitHub itself. Bots are left out; only names, logins and commit counts are kept.
//
//   pnpm credits:sync        before a release (docs/release-checklist.md §1)
//
// Unauthenticated GitHub API calls are limited to 60 an hour; set GITHUB_TOKEN (or GH_TOKEN)
// to raise that.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const repository = 'KhanAmaan55/pigeon';
const output = join(root, 'packages/ui/src/features/settings/contributors.json');
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;

async function github(path) {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'pigeon-credits-sync',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} for ${path}: ${await response.text()}`);
  }
  return response.json();
}

const people = [];
for (let page = 1; ; page++) {
  const batch = await github(`repos/${repository}/contributors?per_page=100&page=${page}`);
  people.push(...batch);
  if (batch.length < 100) break;
}

const contributors = [];
for (const person of people) {
  if (person.type !== 'User' || person.login.endsWith('[bot]')) continue;
  const profile = await github(`users/${encodeURIComponent(person.login)}`);
  contributors.push({
    login: person.login,
    name: profile.name?.trim() || person.login,
    contributions: person.contributions,
  });
}
contributors.sort((a, b) => b.contributions - a.contributions || a.login.localeCompare(b.login));

const text = `${JSON.stringify(contributors, null, 2)}\n`;
const count = `${contributors.length} ${contributors.length === 1 ? 'contributor' : 'contributors'}`;
let before = '';
try {
  before = readFileSync(output, 'utf8');
} catch {
  // First run.
}
if (text === before) {
  console.log(`Contributors are up to date (${count}).`);
} else {
  writeFileSync(output, text);
  console.log(`Wrote ${count} to ${output.slice(root.length + 1)}.`);
}
