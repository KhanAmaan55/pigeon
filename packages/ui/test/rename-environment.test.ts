import { ProjectSession } from '@pigeon/core';
import { MemoryAppState, MemoryFs } from '@pigeon/platform';
import { describe, expect, it, vi } from 'vitest';

import { renameEnvironment } from '../src/features/environments/rename';

async function stagingWithFailedRename() {
  const fs = new MemoryFs({ id: 'rename' });
  await fs.writeFileAtomic(
    'staging.postman_environment.json',
    '{"id":"stg","name":"Staging","values":[]}',
  );
  const appState = new MemoryAppState();
  const session = await ProjectSession.fromFs(fs, { appState });
  const set = vi.spyOn(appState, 'set').mockRejectedValueOnce(new Error('disk full'));
  await expect(renameEnvironment(session, 'stg', 'Prod')).rejects.toThrow('disk full');
  return { session, set };
}

const value = { key: 'token', value: 'x', enabled: true, type: 'default' as const };

describe('renameEnvironment', () => {
  it('can be retried after saving the rename failed', async () => {
    const { session, set } = await stagingWithFailedRename();

    expect(session.findEnvironment('stg')?.name).toBe('Prod');
    expect(session.changeState('stg')).toBe('unsaved');

    // The same name again saves it this time.
    await renameEnvironment(session, 'stg', 'Prod');
    expect(session.changeState('stg')).toBe('updated');
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('does not save later edits once the failed rename was saved another way', async () => {
    const { session } = await stagingWithFailedRename();
    await session.save(['stg']);
    session.apply({ type: 'setEnvironmentValues', id: 'stg', values: [value] });
    await renameEnvironment(session, 'stg', 'Prod');
    expect(session.changeState('stg')).toBe('unsaved');
  });

  it('does not save later edits once the failed rename was discarded', async () => {
    const { session } = await stagingWithFailedRename();
    session.discardUnsaved('stg');
    session.apply({ type: 'setEnvironmentValues', id: 'stg', values: [value] });
    await renameEnvironment(session, 'stg', 'Prod');
    expect(session.findEnvironment('stg')?.name).toBe('Prod');
    expect(session.changeState('stg')).toBe('unsaved');
  });
});
