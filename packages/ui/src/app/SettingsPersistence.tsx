import type { ExecutionPreferences } from '@pigeon/core';
import { DEFAULT_VOLATILE_HEADERS } from '@pigeon/core';
import { useEffect, useRef } from 'react';

import { usePlatform } from './PlatformProvider';
import type { TextSize } from './preferences';
import { TEXT_SIZES, usePreferencesStore } from './preferences';
import type { ThemePreference } from './theme';
import { useTheme } from './theme';

/** `app` / `preferences` in local app state (docs/file-format.md §6). */
export const PREFERENCES_KEY = 'preferences';

export interface StoredPreferences {
  theme?: ThemePreference;
  execution?: Partial<ExecutionPreferences>;
  /** Only stored once changed from the defaults (so new defaults reach everyone else). */
  volatileHeaders?: string[];
  autoCompare?: boolean;
  recordHistory?: boolean;
  checkForUpdates?: boolean;
  textSize?: TextSize;
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/**
 * Loads the theme and request defaults from local app state once, then writes them back on
 * every change. Renders nothing.
 */
export function SettingsPersistence() {
  const { appState } = usePlatform();
  const { preference, setPreference } = useTheme();
  const preferences = usePreferencesStore();
  const loaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void appState
      .get<StoredPreferences>('app', PREFERENCES_KEY)
      .then(
        (stored) => ({ read: true, stored }),
        () => ({ read: false, stored: undefined }),
      )
      .then(({ read, stored }) => {
        if (cancelled) return;
        // Unread preferences may have turned the update check off: no automatic checks then.
        if (!read && preferences) preferences.getState().setCheckForUpdates(false);
        if (stored?.theme && THEMES.includes(stored.theme)) setPreference(stored.theme);
        if (stored?.execution && preferences) preferences.getState().setExecution(stored.execution);
        if (typeof stored?.autoCompare === 'boolean' && preferences) {
          preferences.getState().setAutoCompare(stored.autoCompare);
        }
        if (typeof stored?.recordHistory === 'boolean' && preferences) {
          preferences.getState().setRecordHistory(stored.recordHistory);
        }
        if (stored?.textSize && TEXT_SIZES.includes(stored.textSize) && preferences) {
          preferences.getState().setTextSize(stored.textSize);
        }
        if (typeof stored?.checkForUpdates === 'boolean' && preferences) {
          preferences.getState().setCheckForUpdates(stored.checkForUpdates);
        }
        if (Array.isArray(stored?.volatileHeaders) && preferences) {
          preferences
            .getState()
            .setVolatileHeaders(stored.volatileHeaders.filter((h) => typeof h === 'string'));
        }
        // Readiness first: the save below must not run for it, or a failed read would write
        // the defaults over the stored preferences.
        preferences?.getState().markLoaded();
        loaded.current = true;
      });
    return () => {
      cancelled = true;
    };
    // Load once per platform.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appState]);

  // Save the theme and request defaults whenever they change (after the initial load).
  useEffect(() => {
    const write = () => {
      if (!loaded.current) return;
      const execution = preferences?.getState().execution;
      const volatileHeaders = preferences?.getState().volatileHeaders;
      const autoCompare = preferences?.getState().autoCompare;
      const recordHistory = preferences?.getState().recordHistory;
      const checkForUpdates = preferences?.getState().checkForUpdates;
      const textSize = preferences?.getState().textSize;
      void appState
        .set<StoredPreferences>('app', PREFERENCES_KEY, {
          theme: preference,
          ...(execution ? { execution } : {}),
          ...(autoCompare === false ? { autoCompare } : {}),
          ...(recordHistory === false ? { recordHistory } : {}),
          ...(checkForUpdates === false ? { checkForUpdates } : {}),
          ...(textSize && textSize !== 'medium' ? { textSize } : {}),
          ...(volatileHeaders && volatileHeaders !== DEFAULT_VOLATILE_HEADERS
            ? { volatileHeaders: [...volatileHeaders] }
            : {}),
        })
        .catch(() => undefined);
    };
    write();
    return preferences?.subscribe(write);
  }, [appState, preference, preferences]);

  // The text size applies to the whole page: styles/index.css scales the type for it.
  useEffect(() => {
    const apply = () => {
      const size = preferences?.getState().textSize ?? 'medium';
      if (size === 'medium') delete document.documentElement.dataset['textSize'];
      else document.documentElement.dataset['textSize'] = size;
    };
    apply();
    return preferences?.subscribe(apply);
  }, [preferences]);

  return null;
}
