import { describe, it } from 'vitest';

import type { Capabilities } from '../capabilities';
import { PickedFileStore } from '../picked-files';
import type { Transport } from '../transport';
import { transportConformanceCases } from './transport-cases';

export interface TransportConformanceOptions {
  /** `@pigeon/test-server` base URL; a function when the server starts in `beforeAll`. */
  baseUrl: string | (() => string);
  /** Case id → why it fails for now. These run as expected failures (`it.fails`). */
  expectedFailures?: Readonly<Record<string, string>>;
}

/**
 * Registers the shared transport cases (./transport-cases.ts) as Vitest tests:
 * `transportConformance('MockTransport', (pickedFiles) => transport, caps, { baseUrl })`.
 * `createTransport` must read `picked` file refs from the store it is given.
 */
export function transportConformance(
  name: string,
  createTransport: (pickedFiles: PickedFileStore) => Transport,
  caps: Readonly<Capabilities>,
  opts: TransportConformanceOptions,
): void {
  const baseUrl = () => (typeof opts.baseUrl === 'function' ? opts.baseUrl() : opts.baseUrl);

  describe(`Transport conformance: ${name}`, () => {
    for (const testCase of transportConformanceCases(caps)) {
      const run = () => {
        const pickedFiles = new PickedFileStore();
        return testCase.run({
          transport: createTransport(pickedFiles),
          pickedFiles,
          baseUrl: baseUrl(),
        });
      };
      const reason = opts.expectedFailures?.[testCase.id];
      if (testCase.skip !== undefined) {
        it.skip(`${testCase.title} (${testCase.skip})`, run);
      } else if (reason !== undefined) {
        it.fails(`${testCase.title} (expected failure: ${reason})`, run);
      } else {
        it(testCase.title, run, 10_000);
      }
    }
  });
}
