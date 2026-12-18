/**
 * Pigeon's own web pages (Settings → About). The desktop opens them in the default browser by
 * name, never by URL: its `open_link` command only knows these (apps/desktop/src-tauri/src/menu.rs).
 */
export type PigeonLink = 'repository' | 'issues' | 'releases' | 'license' | 'contributors';

export const PIGEON_LINKS: Readonly<Record<PigeonLink, string>> = {
  repository: 'https://github.com/KhanAmaan55/pigeon',
  issues: 'https://github.com/KhanAmaan55/pigeon/issues',
  releases: 'https://github.com/KhanAmaan55/pigeon/releases',
  license: 'https://github.com/KhanAmaan55/pigeon/blob/main/LICENSE',
  contributors: 'https://github.com/KhanAmaan55/pigeon/graphs/contributors',
};
