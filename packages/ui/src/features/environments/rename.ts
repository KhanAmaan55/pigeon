import type { ProjectSession } from '@pigeon/core';

/**
 * Renames an environment and saves it (as a draft, like Save) right away, so a rename needs no
 * Save. An environment that already has other unsaved edits isn't saved: the rename joins them,
 * and Save keeps them together. Blank or unchanged names do nothing. Throws what `apply` throws
 * (e.g. a name another environment has).
 */
export async function renameEnvironment(
  session: ProjectSession,
  id: string,
  name: string,
): Promise<void> {
  const environment = session.findEnvironment(id);
  const next = name.trim();
  if (!environment || next === '' || next === environment.name) return;
  const hadUnsaved = session.isUnsaved(id);
  session.apply({ type: 'renameEnvironment', id, name: next });
  if (!hadUnsaved && session.localState) await session.save([id]);
}
