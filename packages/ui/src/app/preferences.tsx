import type { ExecutionPreferences } from '@pigeon/core';
import { DEFAULT_PREFERENCES, DEFAULT_VOLATILE_HEADERS } from '@pigeon/core';
import type { ReactNode } from 'react';
import { createContext, useContext, useState } from 'react';
import { createStore, useStore } from 'zustand';

/**
 * App preferences. Request defaults only for now (docs/api-execution.md §8: default timeout
 * 30 s, `0` = none); persisted by `SettingsPersistence`.
 */
/** Settings → Appearance → Text size, smallest first; `medium` is the default scale. */
export type TextSize = 'very-small' | 'small' | 'medium' | 'large' | 'very-large';
export const TEXT_SIZES: readonly TextSize[] = [
  'very-small',
  'small',
  'medium',
  'large',
  'very-large',
];

export interface PreferencesState {
  execution: ExecutionPreferences;
  setExecution: (patch: Partial<ExecutionPreferences>) => void;
  /** Response headers "Save as example" leaves out. */
  volatileHeaders: readonly string[];
  setVolatileHeaders: (headers: readonly string[]) => void;
  /** Compare every response with its baseline example after a send. */
  autoCompare: boolean;
  setAutoCompare: (autoCompare: boolean) => void;
  /** Keep a local history of sends per project. */
  recordHistory: boolean;
  setRecordHistory: (recordHistory: boolean) => void;
  textSize: TextSize;
  setTextSize: (textSize: TextSize) => void;
  /** Desktop: look for a new release at most once a day (Settings → About → Updates). */
  checkForUpdates: boolean;
  setCheckForUpdates: (checkForUpdates: boolean) => void;
  /** The stored preferences have been applied (`SettingsPersistence`); false in feature tests. */
  loaded: boolean;
  markLoaded: () => void;
}

export type PreferencesStore = ReturnType<typeof createPreferencesStore>;

export function createPreferencesStore(initial: Partial<ExecutionPreferences> = {}) {
  return createStore<PreferencesState>()((set, get) => ({
    execution: { ...DEFAULT_PREFERENCES, ...initial },
    setExecution: (patch) => set({ execution: { ...get().execution, ...patch } }),
    volatileHeaders: DEFAULT_VOLATILE_HEADERS,
    setVolatileHeaders: (volatileHeaders) => set({ volatileHeaders }),
    autoCompare: true,
    setAutoCompare: (autoCompare) => set({ autoCompare }),
    recordHistory: true,
    setRecordHistory: (recordHistory) => set({ recordHistory }),
    textSize: 'medium',
    setTextSize: (textSize) => set({ textSize }),
    checkForUpdates: true,
    setCheckForUpdates: (checkForUpdates) => set({ checkForUpdates }),
    loaded: false,
    markLoaded: () => set({ loaded: true }),
  }));
}

const PreferencesContext = createContext<PreferencesStore | null>(null);

export function PreferencesProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Partial<ExecutionPreferences>;
}) {
  const [store] = useState(() => createPreferencesStore(initial));
  return <PreferencesContext.Provider value={store}>{children}</PreferencesContext.Provider>;
}

/** The provider's store, or `null` outside one (feature tests); callers fall back to defaults. */
export function usePreferencesStore(): PreferencesStore | null {
  return useContext(PreferencesContext);
}

/** Used outside a `PreferencesProvider` (feature tests): never changes. */
const defaultStore = createPreferencesStore();

/** Current request defaults; `DEFAULT_PREFERENCES` outside a provider. */
export function useExecutionDefaults(): ExecutionPreferences {
  return useStore(usePreferencesStore() ?? defaultStore, (state) => state.execution);
}

/** Headers "Save as example" drops; the defaults outside a provider. */
export function useVolatileHeaders(): readonly string[] {
  return useStore(usePreferencesStore() ?? defaultStore, (state) => state.volatileHeaders);
}

/** `30 s`, `1500 ms`, or `no timeout` for `0`. */
export function formatTimeoutPreference(ms: number): string {
  if (ms === 0) return 'no timeout';
  return ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`;
}

export function usePreferences<T>(selector: (state: PreferencesState) => T): T {
  const store = usePreferencesStore();
  if (!store) throw new Error('usePreferences() must be used inside <PreferencesProvider>');
  return useStore(store, selector);
}
