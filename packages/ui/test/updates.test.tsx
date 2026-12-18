import type { Platform } from '@pigeon/platform';
import { PIGEON_VERSION } from '@pigeon/core';
import { createMemoryPlatform, MemoryUpdater } from '@pigeon/platform';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PigeonApp } from '../src/app/PigeonApp';
import { PREFERENCES_KEY } from '../src/app/SettingsPersistence';
import { noteBlocks, noteSpans } from '../src/features/updates/UpdateUi';
import {
  CHECK_INTERVAL_MS,
  createUpdatesStore,
  UPDATES_KEY,
} from '../src/features/updates/updates';
import { openSettingsCategory } from '../src/features/settings/SettingsView';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NEXT = {
  version: '9.9.9',
  currentVersion: PIGEON_VERSION,
  notes: '### Added\n\n- Restart to update.',
};

function platformWith(updater: MemoryUpdater | undefined): Platform {
  return { ...createMemoryPlatform({ os: 'macos' }), ...(updater ? { updater } : {}) };
}

async function openAbout(user: ReturnType<typeof userEvent.setup>) {
  openSettingsCategory('about');
  await user.click(screen.getByTestId('activity-settings'));
  return screen.findByTestId('settings-row-updates');
}

describe('updates', () => {
  it('checks once a day on its own, then offers Restart to update with the notes', async () => {
    const updater = new MemoryUpdater();
    updater.next = NEXT;
    const platform = platformWith(updater);
    render(<PigeonApp platform={platform} />);
    const user = userEvent.setup();

    const pill = await screen.findByTestId('status-update');
    expect(pill.textContent).toBe('Update to 9.9.9');
    expect(updater.checks).toBe(1);
    const stored = await platform.appState.get<{ checkedAt: number }>('app', UPDATES_KEY);
    expect(stored?.checkedAt).toBeGreaterThan(Date.now() - 60_000);
    expect(stored).toMatchObject({ available: NEXT });

    await user.click(pill);
    const dialog = await screen.findByTestId('update-dialog');
    expect(within(dialog).getByRole('heading').textContent).toBe('Pigeon 9.9.9 is available');
    expect(within(dialog).getByTestId('update-notes').textContent).toContain('Restart to update.');
    await user.click(within(dialog).getByTestId('update-restart'));
    await waitFor(() => expect(updater.installed).toEqual(['9.9.9']));
  });

  it('does not check on its own when turned off, or within a day of the last check', async () => {
    const off = new MemoryUpdater();
    const platform = platformWith(off);
    await platform.appState.set('app', PREFERENCES_KEY, { checkForUpdates: false });
    render(<PigeonApp platform={platform} />);
    const user = userEvent.setup();
    const row = await openAbout(user);
    expect((within(row).getByTestId('preference-check-updates') as HTMLInputElement).checked).toBe(
      false,
    );
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(off.checks).toBe(0);
    cleanup();

    const recent = new MemoryUpdater();
    const again = platformWith(recent);
    await again.appState.set('app', UPDATES_KEY, { checkedAt: Date.now() - CHECK_INTERVAL_MS / 2 });
    render(<PigeonApp platform={again} />);
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(recent.checks).toBe(0);
    cleanup();

    // An update found earlier (then "Later") is offered again at the next launch, from what
    // was stored: no new feed request within the day.
    const offered = new MemoryUpdater();
    offered.next = NEXT;
    const relaunched = platformWith(offered);
    await relaunched.appState.set('app', UPDATES_KEY, {
      checkedAt: Date.now() - 60_000,
      available: NEXT,
    });
    render(<PigeonApp platform={relaunched} />);
    expect((await screen.findByTestId('status-update')).textContent).toBe('Update to 9.9.9');
    expect(offered.checks).toBe(0);
    // Installing reads the feed first; a newer release than the one shown is offered instead.
    offered.next = { ...NEXT, version: '9.9.10', notes: 'Newer notes.' };
    await user.click(screen.getByTestId('status-update'));
    await user.click(
      within(await screen.findByTestId('update-dialog')).getByTestId('update-restart'),
    );
    await waitFor(() =>
      expect(within(screen.getByTestId('update-dialog')).getByRole('heading').textContent).toBe(
        'Pigeon 9.9.10 is available',
      ),
    );
    expect(offered.checks).toBe(1);
    expect(offered.installed).toEqual([]);
    await user.click(within(screen.getByTestId('update-dialog')).getByTestId('update-restart'));
    await waitFor(() => expect(offered.installed).toEqual(['9.9.10']));
    expect(offered.checks).toBe(1);
    cleanup();

    // An offer stored by another version (Pigeon was updated since) is dropped.
    const stale = new MemoryUpdater();
    const updated = platformWith(stale);
    await updated.appState.set('app', UPDATES_KEY, {
      checkedAt: Date.now() - 60_000,
      available: { ...NEXT, currentVersion: '0.0.1' },
    });
    render(<PigeonApp platform={updated} />);
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByTestId('status-update')).toBeNull();
  });

  it('checks when asked from Settings → About and says when it is the latest', async () => {
    const updater = new MemoryUpdater();
    const platform = platformWith(updater);
    await platform.appState.set('app', PREFERENCES_KEY, { checkForUpdates: false });
    render(<PigeonApp platform={platform} />);
    const user = userEvent.setup();
    const row = await openAbout(user);
    await user.click(within(row).getByTestId('updates-check'));
    await waitFor(() =>
      expect(within(row).getByTestId('updates-status').textContent).toMatch(
        /^You have the latest version/,
      ),
    );

    updater.failCheck = new Error('offline');
    await user.click(within(row).getByTestId('updates-check'));
    await waitFor(() =>
      expect(within(row).getByTestId('updates-status').textContent).toBe(
        'Could not check for updates: offline',
      ),
    );
    expect(screen.queryByTestId('status-update')).toBeNull();
  });

  it('neither writes preferences nor checks on its own when reading them failed', async () => {
    const updater = new MemoryUpdater();
    const platform = platformWith(updater);
    const get = platform.appState.get.bind(platform.appState);
    platform.appState.get = ((scope: string, key: string) =>
      key === PREFERENCES_KEY
        ? Promise.reject(new Error('disk busy'))
        : get(scope as 'app', key)) as typeof platform.appState.get;
    const set = vi.spyOn(platform.appState, 'set');
    render(<PigeonApp platform={platform} />);
    const user = userEvent.setup();
    // The stored preferences may turn the automatic check off; checking by hand still works.
    const row = await openAbout(user);
    await waitFor(() =>
      expect(
        (within(row).getByTestId('preference-check-updates') as HTMLInputElement).checked,
      ).toBe(false),
    );
    expect(updater.checks).toBe(0);
    await user.click(within(row).getByTestId('updates-check'));
    await waitFor(() => expect(updater.checks).toBe(1));
    expect(set.mock.calls.filter(([, key]) => key === PREFERENCES_KEY)).toEqual([]);
  });

  it('keeps an offered update through a later check, even one that fails', async () => {
    const updater = new MemoryUpdater();
    updater.next = NEXT;
    const store = createUpdatesStore(updater);
    await waitFor(() => expect(store.getState().enabled).toBe(true));
    await store.getState().check();
    store.getState().openDialog();

    updater.failCheck = new Error('offline');
    const checking = store.getState().check();
    // While the feed is read again, the offer (and its open dialog) stays.
    expect(store.getState().status).toEqual({ kind: 'checking', update: NEXT });
    await checking;
    expect(store.getState().status).toMatchObject({ kind: 'error', update: NEXT });
    expect(store.getState().dialogOpen).toBe(true);

    // Restart to update still works from there.
    await store.getState().install();
    expect(updater.installed).toEqual(['9.9.9']);
  });

  it('shows CHANGELOG notes as headings, bullets and paragraphs', () => {
    expect(
      noteBlocks(
        '### Added\n\n- **Restart to update**, with the\n  release `notes`.\n- See [docs](https://x).\n\nThanks.',
      ),
    ).toEqual([
      { kind: 'heading', text: 'Added' },
      { kind: 'item', text: '**Restart to update**, with the release `notes`.' },
      { kind: 'item', text: 'See docs.' },
      { kind: 'text', text: 'Thanks.' },
    ]);
  });

  it('formats bold and code inside release notes, and leaves stray markers as text', () => {
    expect(
      noteSpans('Open **Settings → About**, run `pnpm credits:sync` (not `**this**`).'),
    ).toEqual([
      { kind: 'text', text: 'Open ' },
      { kind: 'bold', text: 'Settings → About' },
      { kind: 'text', text: ', run ' },
      { kind: 'code', text: 'pnpm credits:sync' },
      { kind: 'text', text: ' (not ' },
      { kind: 'code', text: '**this**' },
      { kind: 'text', text: ').' },
    ]);
    expect(noteSpans('2 * 3 ** 4 and a lone ` tick')).toEqual([
      { kind: 'text', text: '2 * 3 ** 4 and a lone ` tick' },
    ]);
  });

  it('explains when this build or platform cannot update itself', async () => {
    const user = userEvent.setup();
    render(<PigeonApp platform={platformWith(new MemoryUpdater(false))} />);
    expect((await openAbout(user)).textContent).toContain('wasn’t built with the update key');
    cleanup();

    render(<PigeonApp platform={platformWith(undefined)} />);
    expect((await openAbout(user)).textContent).toContain('can’t update itself');
  });
});
