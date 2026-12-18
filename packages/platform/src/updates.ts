/**
 * In-app updates (desktop): check Pigeon's release feed, then download, install and restart.
 * Only builds made with the update key can verify updates; others report `enabled() === false`.
 */

export interface AvailableUpdate {
  /** The new version, e.g. "1.0.2". */
  version: string;
  /** The running version. */
  currentVersion: string;
  /** Publish date (RFC 3339), when the feed has one. */
  date?: string;
  /** Release notes (Markdown), when the feed has them. */
  notes?: string;
}

export interface Updater {
  /** Whether this build can update itself (it was built with the update key). */
  enabled(): Promise<boolean>;
  /** The newer release, or null when this is the latest. Rejects when the feed can't be read. */
  check(): Promise<AvailableUpdate | null>;
  /**
   * Downloads and installs the update `check` found, reporting progress (0–1, or null while the
   * size is unknown), then restarts Pigeon. Windows hands over to the installer, which reopens it.
   */
  installAndRestart(onProgress?: (fraction: number | null) => void): Promise<void>;
}

/** An updater for tests and previews: `next` is what `check` finds. */
export class MemoryUpdater implements Updater {
  next: AvailableUpdate | null = null;
  checks = 0;
  installed: string[] = [];
  failCheck: Error | null = null;

  constructor(readonly isEnabled = true) {}

  async enabled(): Promise<boolean> {
    return this.isEnabled;
  }

  async check(): Promise<AvailableUpdate | null> {
    this.checks++;
    if (this.failCheck) throw this.failCheck;
    return this.next;
  }

  async installAndRestart(onProgress?: (fraction: number | null) => void): Promise<void> {
    if (!this.next) throw new Error('No update to install.');
    onProgress?.(null);
    onProgress?.(1);
    this.installed.push(this.next.version);
  }
}
