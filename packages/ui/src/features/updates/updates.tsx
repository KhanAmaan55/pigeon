import type { AvailableUpdate, Updater } from '@pigeon/platform';
import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useState } from 'react';
import { createStore, useStore } from 'zustand';

import { usePlatform } from '../../app/PlatformProvider';
import { usePreferencesStore } from '../../app/preferences';

/**
 * `app` / `updates` in local app state: when the feed was last read and the newer version it
 * offered, if any (offered again at the next launch, not a day later).
 */
export interface StoredUpdateCheck {
  checkedAt: number;
  available?: string;
}

/** Key of `StoredUpdateCheck`. */
export const UPDATES_KEY = 'updates';
/** Automatic checks run at most this often. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** How often an open app looks whether a day has passed since the last check. */
const WAKE_MS = 60 * 60 * 1000;

export type UpdateStatus =
  | { kind: 'idle' }
  /** `update`: the one already offered, kept while the feed is read again. */
  | { kind: 'checking'; update?: AvailableUpdate }
  | { kind: 'latest'; checkedAt: number }
  | { kind: 'available'; update: AvailableUpdate }
  | { kind: 'installing'; update: AvailableUpdate; progress: number | null }
  | { kind: 'error'; message: string; update?: AvailableUpdate };

export interface UpdatesState {
  /** Whether this build can update itself; null until known. */
  enabled: boolean | null;
  status: UpdateStatus;
  /** The "Restart to update" dialog is open. */
  dialogOpen: boolean;
  /** Reads the release feed now. */
  check: () => Promise<void>;
  /** Downloads and installs the available update, then restarts. */
  install: () => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createUpdatesStore(
  updater: Updater | undefined,
  remember: (check: StoredUpdateCheck) => void = () => undefined,
  now: () => number = Date.now,
) {
  const store = createStore<UpdatesState>()((set, get) => ({
    enabled: updater ? null : false,
    status: { kind: 'idle' },
    dialogOpen: false,
    check: async () => {
      if (!updater || !get().enabled) return;
      const { status } = get();
      if (status.kind === 'checking' || status.kind === 'installing') return;
      // A check (the daily one, say) must not take away an update that is already offered.
      const offered =
        status.kind === 'available' || status.kind === 'error' ? status.update : undefined;
      set({ status: offered ? { kind: 'checking', update: offered } : { kind: 'checking' } });
      try {
        const update = await updater.check();
        const checkedAt = now();
        remember(update ? { checkedAt, available: update.version } : { checkedAt });
        set({ status: update ? { kind: 'available', update } : { kind: 'latest', checkedAt } });
      } catch (error) {
        const failed = `Could not check for updates: ${message(error)}`;
        set({
          status: offered
            ? { kind: 'error', message: failed, update: offered }
            : { kind: 'error', message: failed },
        });
      }
    },
    install: async () => {
      const { status } = get();
      const update =
        status.kind === 'available' || status.kind === 'error' ? status.update : undefined;
      if (!updater || !update) return;
      set({ status: { kind: 'installing', update, progress: null } });
      try {
        await updater.installAndRestart((progress) =>
          set({ status: { kind: 'installing', update, progress } }),
        );
      } catch (error) {
        set({
          status: {
            kind: 'error',
            update,
            message: `Could not install the update: ${message(error)}`,
          },
        });
      }
    },
    openDialog: () => set({ dialogOpen: true }),
    closeDialog: () => set({ dialogOpen: false }),
  }));
  if (updater) {
    void updater.enabled().then(
      (enabled) => store.setState({ enabled }),
      () => store.setState({ enabled: false }),
    );
  }
  return store;
}

type UpdatesStore = ReturnType<typeof createUpdatesStore>;
const UpdatesContext = createContext<UpdatesStore | null>(null);

/**
 * In-app updates (docs/ui-ux.md §3.11): the platform's updater, a daily check while
 * "Check for updates automatically" is on, and "Restart to update".
 */
export function UpdatesProvider({ children }: { children: ReactNode }) {
  const { updater, appState } = usePlatform();
  const [store] = useState(() =>
    createUpdatesStore(updater, (check) => {
      void appState.set('app', UPDATES_KEY, check).catch(() => undefined);
    }),
  );
  return (
    <UpdatesContext.Provider value={store}>
      <AutoUpdateCheck store={store} />
      {children}
    </UpdatesContext.Provider>
  );
}

const fallback = createUpdatesStore(undefined);

export function useUpdates<T>(selector: (state: UpdatesState) => T): T {
  return useStore(useContext(UpdatesContext) ?? fallback, selector);
}

/**
 * Reads the feed when the app starts and then hourly, if a day has passed since the last check,
 * only once the stored preferences are in (so a user who turned it off is never checked).
 */
function AutoUpdateCheck({ store }: { store: UpdatesStore }) {
  const { appState } = usePlatform();
  const preferences = usePreferencesStore();
  const loaded = useStore(preferences ?? fallbackPreferences, (s) => s.loaded);
  const automatic = useStore(preferences ?? fallbackPreferences, (s) => s.checkForUpdates);
  const enabled = useStore(store, (s) => s.enabled);

  useEffect(() => {
    if (!loaded || !automatic || !enabled) return;
    let stopped = false;
    const wake = async () => {
      const stored = await appState
        .get<Partial<Record<keyof StoredUpdateCheck, unknown>>>('app', UPDATES_KEY)
        .catch(() => undefined);
      const last = typeof stored?.checkedAt === 'number' ? stored.checkedAt : 0;
      const offered =
        typeof stored?.available === 'string' && store.getState().status.kind === 'idle';
      if (stopped) return;
      if (offered || Date.now() - last >= CHECK_INTERVAL_MS) await store.getState().check();
    };
    void wake();
    const timer = setInterval(() => void wake(), WAKE_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [appState, store, loaded, automatic, enabled]);
  return null;
}

/** Outside a PreferencesProvider (feature tests): never loaded, so no automatic checks. */
const fallbackPreferences = createStore(() => ({ loaded: false, checkForUpdates: false }));
