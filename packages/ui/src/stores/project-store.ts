/**
 * One store per open project (docs/architecture.md §8): mirrors `ProjectSession` through
 * `onChange` and adds the project's UI state (explorer expansion, selection, request tabs).
 * Stores are never shared between projects.
 */

import type {
  ChangeState,
  Problem,
  ProjectModel,
  ProjectSession,
  ComparisonResult,
  ConsoleEntry,
} from '@pigeon/core';
import { findContainer, GLOBALS_ENTITY_ID, rememberComparison } from '@pigeon/core';

import { RUNNER_TAB_ID } from '../features/runner/tab';
import { createStore } from 'zustand';

/** Console entries kept per project. */
export const CONSOLE_LIMIT = 500;

/** An open request tab. An unpinned tab is the *preview* tab (at most one, replaced by the next preview). */
export interface TabRef {
  id: string;
  pinned: boolean;
}

export interface ProjectState {
  model: ProjectModel;
  problems: readonly Problem[];
  readOnly: boolean;
  /** Entities with in-memory (unsaved) edits. */
  unsaved: Readonly<Record<string, true>>;
  /** Non-clean entities: unsaved edits or saved drafts (data-model.md §10). */
  changes: Readonly<Record<string, Exclude<ChangeState, 'clean'>>>;
  /** Selected environment; `null` = No environment. */
  selectedEnvironmentId: string | null;
  /** Current values by scope (local only). */
  currentValues: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Unsaved entities whose file changed on disk ("Reload or keep editing?"). */
  external: Readonly<Record<string, true>>;
  /** Entities deleted by a saved draft (still in the files), for the explorer. */
  deleted: ReturnType<ProjectSession['deletedEntities']>;
  /** Latest comparison per request; local only. */
  comparisons: Readonly<Record<string, ComparisonResult>>;
  setComparison: (result: ComparisonResult) => void;
  /** Run pre-request scripts on send (per project, local state). */
  scriptsEnabled: boolean;
  setScriptsEnabled: (enabled: boolean) => void;
  /** Script console output of this project, oldest first, at most `CONSOLE_LIMIT` (in memory). */
  console: readonly ConsoleEntry[];
  appendConsole: (entries: readonly ConsoleEntry[]) => void;
  clearConsole: () => void;
  /** Response panel position, remembered per project. */
  dock: 'bottom' | 'right';
  setDock: (dock: 'bottom' | 'right') => void;
  /** Expanded collection/folder ids. */
  expanded: Readonly<Record<string, true>>;
  /** Selected explorer item. */
  selectedId: string | null;
  tabs: readonly TabRef[];
  activeTabId: string | null;
  /** Entity being renamed inline in the explorer. */
  renamingId: string | null;
  /** Explorer filter text. */
  filter: string;
  startRename: (id: string) => void;
  cancelRename: () => void;
  setFilter: (filter: string) => void;
  toggle: (id: string) => void;
  setExpanded: (id: string, expanded: boolean) => void;
  select: (id: string | null) => void;
  /** Opens (or focuses) a request tab; `pin: false` uses the preview tab. */
  openTab: (id: string, opts?: { pin?: boolean }) => void;
  pinTab: (id: string) => void;
  /** Closes without asking; callers check `unsaved` first. */
  closeTab: (id: string) => void;
  activateTab: (id: string) => void;
  /** Activates the next (`1`) or previous (`-1`) tab, wrapping around. */
  cycleTab: (delta: 1 | -1) => void;
  refresh: () => Promise<void>;
}

export type ProjectStore = ReturnType<typeof createProjectStore> & { dispose: () => void };

export function createProjectStore(session: ProjectSession) {
  const snapshot = () => {
    const changes: Record<string, Exclude<ChangeState, 'clean'>> = {};
    for (const draft of session.drafts) {
      const state = session.changeState(draft.ref.id);
      if (state !== 'clean') changes[draft.ref.id] = state;
    }
    for (const id of session.unsavedIds()) changes[id] = 'unsaved';
    // A saved edit that no longer applies (e.g. a new request whose folder is gone) is listed
    // too, so Pending Changes can discard it.
    for (const draft of session.staleDrafts) {
      changes[draft.ref.id] ??=
        draft.op === 'create' ? 'created' : draft.op === 'delete' ? 'deleted' : 'updated';
    }
    for (const conflict of session.conflicts) changes[conflict.entityId] = 'conflict';
    return {
      model: session.getWorkingModel(),
      problems: session.problems,
      readOnly: session.readOnly,
      unsaved: Object.fromEntries(session.unsavedIds().map((id) => [id, true as const])),
      changes,
      selectedEnvironmentId: session.selectedEnvironmentId,
      currentValues: session.allCurrentValues(),
      external: Object.fromEntries(session.externallyChanged().map((id) => [id, true as const])),
      deleted: session.deletedEntities(),
    };
  };
  // Restore UI state from local state, dropping tabs of requests that are gone.
  const saved = session.localState;
  const tabExists = (id: string) =>
    id === GLOBALS_ENTITY_ID ||
    id === RUNNER_TAB_ID ||
    !!(
      session.findRequest(id) ??
      session.findEnvironment(id) ??
      session.findExample(id) ??
      findContainer(session.getWorkingModel(), id)
    );
  const restoredTabs = (saved?.tabs.open ?? []).filter((tab) => tabExists(tab.id));
  const restoredActive =
    saved?.tabs.activeId && restoredTabs.some((t) => t.id === saved.tabs.activeId)
      ? saved.tabs.activeId
      : (restoredTabs.at(-1)?.id ?? null);
  const store = createStore<ProjectState>()((set, get) => ({
    ...snapshot(),
    // Collections start expanded, folders collapsed (unless local state remembers otherwise).
    expanded: Object.fromEntries(
      (saved && saved.explorer.expanded.length > 0
        ? saved.explorer.expanded
        : session.getWorkingModel().collections.map((c) => c.id)
      ).map((id) => [id, true as const]),
    ),
    selectedId: restoredActive,
    tabs: restoredTabs,
    activeTabId: restoredActive,
    dock: saved?.layout.responsePanel ?? 'bottom',
    setDock: (dock) => set({ dock }),
    comparisons: saved?.lastComparisons ?? {},
    scriptsEnabled: saved?.scriptsEnabled !== false,
    setScriptsEnabled: (scriptsEnabled) => {
      set({ scriptsEnabled });
      session.updateLocalState({ scriptsEnabled });
    },
    console: [],
    appendConsole: (entries) => {
      if (entries.length === 0) return;
      set({ console: [...get().console, ...entries].slice(-CONSOLE_LIMIT) });
    },
    clearConsole: () => set({ console: [] }),
    setComparison: (result) => {
      const comparisons = rememberComparison(get().comparisons, result);
      set({ comparisons });
      session.updateLocalState({ lastComparisons: comparisons });
    },
    renamingId: null,
    filter: '',
    startRename: (renamingId) => set({ renamingId }),
    cancelRename: () => set({ renamingId: null }),
    setFilter: (filter) => set({ filter }),
    toggle: (id) => get().setExpanded(id, !get().expanded[id]),
    setExpanded: (id, expanded) => {
      const next = { ...get().expanded };
      if (expanded) next[id] = true;
      else delete next[id];
      set({ expanded: next });
    },
    select: (selectedId) => set({ selectedId }),
    openTab: (id, { pin = false } = {}) => {
      const { tabs } = get();
      const existing = tabs.find((tab) => tab.id === id);
      if (existing) {
        set({
          activeTabId: id,
          selectedId: id,
          tabs:
            pin && !existing.pinned
              ? tabs.map((t) => (t.id === id ? { id, pinned: true } : t))
              : tabs,
        });
        return;
      }
      const tab = { id, pinned: pin };
      const previewIndex = tabs.findIndex((t) => !t.pinned);
      const next =
        !pin && previewIndex !== -1
          ? tabs.map((t, index) => (index === previewIndex ? tab : t))
          : [...tabs, tab];
      set({ tabs: next, activeTabId: id, selectedId: id });
    },
    pinTab: (id) => {
      const { tabs } = get();
      if (tabs.some((t) => t.id === id && !t.pinned)) {
        set({ tabs: tabs.map((t) => (t.id === id ? { id, pinned: true } : t)) });
      }
    },
    closeTab: (id) => {
      const { tabs, activeTabId } = get();
      const index = tabs.findIndex((t) => t.id === id);
      if (index === -1) return;
      const next = tabs.filter((t) => t.id !== id);
      const neighbour = next[Math.min(index, next.length - 1)];
      set({ tabs: next, activeTabId: activeTabId === id ? (neighbour?.id ?? null) : activeTabId });
    },
    activateTab: (id) => set({ activeTabId: id, selectedId: id }),
    cycleTab: (delta) => {
      const { tabs, activeTabId } = get();
      if (tabs.length === 0) return;
      const index = tabs.findIndex((t) => t.id === activeTabId);
      const next = tabs[(index + delta + tabs.length) % tabs.length]!;
      set({ activeTabId: next.id, selectedId: next.id });
    },
    refresh: () => session.reload(),
  }));
  const unsubscribe = session.onChange(() => {
    store.setState(snapshot());
    // Tabs of requests that no longer exist (deleted, or gone on disk) close.
    const { tabs } = store.getState();
    for (const tab of tabs) {
      if (!tabExists(tab.id)) store.getState().closeTab(tab.id);
    }
  });
  // Persist UI state (debounced in core) whenever tabs, expansion or layout change.
  const unsubscribeUi = store.subscribe((state, previous) => {
    if (
      state.tabs === previous.tabs &&
      state.activeTabId === previous.activeTabId &&
      state.expanded === previous.expanded &&
      state.dock === previous.dock
    ) {
      return;
    }
    session.updateLocalState({
      tabs: { open: state.tabs.map((tab) => ({ ...tab })), activeId: state.activeTabId },
      explorer: { expanded: Object.keys(state.expanded) },
      layout: { responsePanel: state.dock },
    });
  });
  return Object.assign(store, {
    dispose: () => {
      unsubscribe();
      unsubscribeUi();
    },
  });
}
