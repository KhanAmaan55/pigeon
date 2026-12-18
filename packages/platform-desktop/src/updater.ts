/**
 * Desktop updates through Tauri's updater and process plugins: the Rust side fetches
 * Pigeon's `latest.json` (release builds only, see apps/desktop/src-tauri/src/main.rs) and
 * verifies each download against the update key before installing it.
 */

import type { AvailableUpdate, Updater } from '@pigeon/platform';
import { invoke } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import type { Update } from '@tauri-apps/plugin-updater';
import { check } from '@tauri-apps/plugin-updater';

/** A feed that doesn't answer fails the check instead of leaving it pending. */
const CHECK_TIMEOUT_MS = 30_000;
/** Generous for a slow connection; a stalled download fails instead of hanging. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

export class DesktopUpdater implements Updater {
  #enabled: Promise<boolean> | undefined;
  #pending: Update | null = null;

  enabled(): Promise<boolean> {
    this.#enabled ??= invoke<boolean>('updates_enabled').catch(() => false);
    return this.#enabled;
  }

  async check(): Promise<AvailableUpdate | null> {
    if (!(await this.enabled())) return null;
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    await this.#pending?.close().catch(() => undefined);
    this.#pending = update;
    if (!update) return null;
    return {
      version: update.version,
      currentVersion: update.currentVersion,
      ...(update.date ? { date: update.date } : {}),
      ...(update.body ? { notes: update.body } : {}),
    };
  }

  async installAndRestart(onProgress?: (fraction: number | null) => void): Promise<void> {
    // An update offered from an earlier check (a previous launch) has no handle here yet: read
    // the feed now, when the user asks to install it.
    this.#pending ??= await check({ timeout: CHECK_TIMEOUT_MS });
    const update = this.#pending;
    if (!update) throw new Error('This update is no longer available.');
    let total: number | undefined;
    let received = 0;
    await update.downloadAndInstall(
      (event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength;
          onProgress?.(total ? 0 : null);
        } else if (event.event === 'Progress') {
          received += event.data.chunkLength;
          onProgress?.(total ? Math.min(1, received / total) : null);
        } else {
          onProgress?.(1);
        }
      },
      { timeout: DOWNLOAD_TIMEOUT_MS },
    );
    // macOS and Linux: the new version is in place; Windows has already exited into the installer.
    await relaunch();
  }
}
