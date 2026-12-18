import type { ProjectEnvironment, ProjectSession } from '@pigeon/core';

/**
 * Environments whose rename could not be saved, as the rename left them: the same name again
 * retries the save. The mark lapses once the environment is saved, discarded or edited since.
 */
const unsavedRenames = new WeakMap<ProjectSession, Map<string, ProjectEnvironment>>();

/**
 * Renames an environment and saves it (as a draft, like Save) right away, so a rename needs no
 * Save. An environment that already has other unsaved edits isn't saved: the rename joins them,
 * and Save keeps them together. Blank or unchanged names do nothing, unless saving that name
 * failed before. Throws what `apply` and `save` throw (e.g. a name another environment has).
 */
export async function renameEnvironment(
  session: ProjectSession,
  id: string,
  name: string,
): Promise<void> {
  const environment = session.findEnvironment(id);
  const next = name.trim();
  const marks = unsavedRenames.get(session);
  const failed =
    environment !== undefined && marks?.get(id) === environment && session.isUnsaved(id);
  if (!failed) marks?.delete(id);
  if (!environment || next === '' || (next === environment.name && !failed)) return;
  const hadUnsaved = session.isUnsaved(id) && !failed;
  if (next !== environment.name) session.apply({ type: 'renameEnvironment', id, name: next });
  if (hadUnsaved || !session.localState) return;
  try {
    await session.save([id]);
    unsavedRenames.get(session)?.delete(id);
  } catch (error) {
    const renamed = session.findEnvironment(id);
    const ids = unsavedRenames.get(session) ?? new Map<string, ProjectEnvironment>();
    if (renamed) unsavedRenames.set(session, ids.set(id, renamed));
    throw error;
  }
}
