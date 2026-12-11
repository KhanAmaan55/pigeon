import { MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import { initializeProject, isPigeonProject, ProjectSession } from '../src/index';

const decoder = new TextDecoder();

describe('initializeProject (PIGN-060)', () => {
  it('writes only one empty Postman collection named after the project', async () => {
    const fs = new MemoryFs();
    await initializeProject(fs, 'Billing API');
    expect((await fs.list('', { recursive: true })).map((entry) => entry.path)).toEqual([
      'billing-api.postman_collection.json',
    ]);
    const text = decoder.decode(await fs.readFile('billing-api.postman_collection.json'));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\t"info": {');
    const json = JSON.parse(text) as { info: { name: string; schema: string }; item: unknown[] };
    expect(json.info.name).toBe('Billing API');
    expect(json.info.schema).toContain('v2.1.0');
    expect(json.item).toEqual([]);

    const session = await ProjectSession.fromFs(fs);
    expect(session.problems).toEqual([]);
    expect(session.getBaseModel().collections.map((c) => [c.name, c.fileKey])).toEqual([
      ['Billing API', 'billing-api'],
    ]);
  });

  it("keeps the folder's own files and never overwrites an existing collection file", async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic('INSTRUCTIONS.md', '# Our team notes\n');
    await fs.writeFileAtomic('.gitattributes', '* text=auto\n');
    expect(await isPigeonProject(fs)).toBe(false);
    await initializeProject(fs, 'Billing');
    expect(await isPigeonProject(fs)).toBe(true);
    expect(decoder.decode(await fs.readFile('INSTRUCTIONS.md'))).toBe('# Our team notes\n');
    expect(decoder.decode(await fs.readFile('.gitattributes'))).toBe('* text=auto\n');
    expect(await fs.exists('pigeon.json')).toBe(false);

    const before = await fs.readText('billing.postman_collection.json');
    await initializeProject(fs, 'Billing');
    expect(await fs.readText('billing.postman_collection.json')).toBe(before);
  });
});
