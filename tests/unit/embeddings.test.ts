import { expect, test } from 'vitest';

import { fixtureEmbeddings, validVector } from '../../apps/api/src/catalog/embeddings.js';

test('embeddings require a nonzero, finite, 1536-dimensional float32 vector', async (): Promise<void> => {
  const provider = fixtureEmbeddings();
  const [query, miss] = await provider.embed(['make a keepsake', 'unsupported']);
  expect(query).toHaveLength(1536);
  expect(validVector(query)).toBe(true);
  expect(miss).toBeUndefined();
  for (const vector of [
    null,
    [1],
    Array(1536).fill(0),
    Array(1537).fill(1),
    Array(1536).fill(NaN),
    Array(1536).fill(Infinity),
    Array(1536).fill(1e80),
    Array(1536).fill(1e-80),
    Array(1536).fill('1'),
  ]) {
    expect(validVector(vector)).toBe(false);
  }
});
