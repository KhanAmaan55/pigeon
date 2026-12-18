import { PIGEON_VERSION } from '@pigeon/core';
import type { PigeonLink } from '@pigeon/platform';
import { createMemoryPlatform, PIGEON_LINKS } from '@pigeon/platform';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlatformProvider } from '../src/app/PlatformProvider';
import {
  AboutApp,
  AboutCredits,
  AboutLinks,
  CONTRIBUTORS,
} from '../src/features/settings/AboutSettings';

afterEach(cleanup);

function renderAbout(openLink?: (link: PigeonLink) => void) {
  const platform = { ...createMemoryPlatform({ os: 'macos' }), ...(openLink ? { openLink } : {}) };
  render(
    <PlatformProvider platform={platform}>
      <AboutApp />
      <AboutLinks />
      <AboutCredits />
    </PlatformProvider>,
  );
}

describe('Settings → About', () => {
  it('shows the version and copies it with the platform for bug reports', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderAbout();
    expect(screen.getByTestId('about-version').textContent).toBe(`v${PIGEON_VERSION}`);
    fireEvent.click(screen.getByTestId('about-copy-version'));
    expect(writeText).toHaveBeenCalledWith(`Pigeon ${PIGEON_VERSION} · Memory (test) · macOS`);
    await waitFor(() =>
      expect(screen.getByTestId('about-copy-version').textContent).toBe('Copied'),
    );
    vi.unstubAllGlobals();
  });

  it('links to Pigeon’s pages, opened by name where the platform opens them', () => {
    renderAbout();
    const issues = screen.getByTestId('about-link-issues');
    expect(issues.tagName).toBe('A');
    expect(issues.getAttribute('href')).toBe(PIGEON_LINKS.issues);
    expect(issues.getAttribute('target')).toBe('_blank');
    cleanup();

    const openLink = vi.fn();
    renderAbout(openLink);
    fireEvent.click(screen.getByTestId('about-link-license'));
    expect(openLink).toHaveBeenCalledWith('license');
    expect(screen.getByTestId('about-link-license').tagName).toBe('BUTTON');
  });

  it('credits the contributors, most commits first, and the license', () => {
    render(
      <PlatformProvider platform={createMemoryPlatform({ os: 'macos' })}>
        <AboutCredits
          contributors={[
            { login: 'KhanAmaan55', name: 'Amaan Khan', contributions: 101 },
            { login: 'octo', name: 'octo', contributions: 1 },
          ]}
        />
      </PlatformProvider>,
    );
    expect(screen.getAllByTestId('about-contributor').map((li) => li.textContent)).toEqual([
      'Amaan Khan @KhanAmaan55 · 101 commits',
      'octo · 1 commit',
    ]);
    expect(screen.getByTestId('about-link-contributors').getAttribute('href')).toBe(
      PIGEON_LINKS.contributors,
    );
    const credits = screen.getByTestId('about-credits').textContent;
    expect(credits).toContain('Contributors (2)');
    expect(credits).toContain('Apache License 2.0');
    expect(credits).not.toContain('Built with');
    expect(credits).toContain('not affiliated with or endorsed by Postman');
  });

  it('reads the contributors pnpm credits:sync copied from GitHub', () => {
    expect(CONTRIBUTORS.length).toBeGreaterThan(0);
    for (const person of CONTRIBUTORS) {
      expect(Object.keys(person).sort()).toEqual(['contributions', 'login', 'name']);
      expect(person.login).toMatch(/^[A-Za-z0-9-]+$/);
      expect(person.contributions).toBeGreaterThan(0);
    }
    const counts = CONTRIBUTORS.map((person) => person.contributions);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });
});
