import { ProjectSession } from '@pigeon/core';
import { MemoryAppState, MemoryFs } from '@pigeon/platform';
import { describe, expect, it, vi } from 'vitest';

import { renameEnvironment } from '../src/features/environments/rename';

describe('renameEnvironment', () => {
  it('can be retried after saving the rename failed', async () => {
    const fs = new MemoryFs({ id: 'rename' });
    await fs.writeFileAtomic(
      'staging.postman_environment.json',
      '{"id":"stg","name":"Staging","values":[]}',
    );
    const appState = new MemoryAppState();
    const session = await ProjectSession.fromFs(fs, { appState });
    const set = vi.spyOn(appState, 'set').mockRejectedValueOnce(new Error('disk full'));

    await expect(renameEnvironment(session, 'stg', 'Prod')).rejects.toThrow('disk full');
    expect(session.findEnvironment('stg')?.name).toBe('Prod');
    expect(session.changeState('stg')).toBe('unsaved');

    // The same name again saves it this time.
    await renameEnvironment(session, 'stg', 'Prod');
    expect(session.changeState('stg')).toBe('updated');
    expect(set).toHaveBeenCalledTimes(2);
  });
});
