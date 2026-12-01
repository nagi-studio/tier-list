import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {pickFeed} from '../src/lib/modelFeed';
import type {Feed} from '../src/lib/modelFeed';
import {modelIdSchema} from '../src/lib/ids';

const feed = (collectedAt: string, models: {id: string; logo?: string}[]): Feed => ({
  models: models.map(({id, logo}) => ({id: modelIdSchema.parse(id), name: id, provider: 'P', date: '2026-01-01', ...(logo && {logo})})),
  source: {collectedAt, sources: [], flagshipRule: '', counts: {models: models.length, flagships: 0, scored: 0}},
});
const bundled = feed('2026-11-01', [{id: 'a', logo: 'logos/known.webp'}]);

test('keeps the bundled list without a newer valid saved one', () => {
  assert.equal(pickFeed(bundled, undefined), bundled);
  assert.equal(pickFeed(bundled, {models: 'oops'}), bundled);
  assert.equal(pickFeed(bundled, feed('2026-11-01', [{id: 'b'}])), bundled);
  assert.equal(pickFeed(bundled, feed('2026-10-01', [{id: 'b'}])), bundled);
});

test('uses a newer saved list, dropping logos the bundle does not ship', () => {
  const picked = pickFeed(bundled, feed('2026-12-01', [{id: 'a', logo: 'logos/known.webp'}, {id: 'b', logo: 'logos/new.webp'}]));
  assert.equal(picked.source.collectedAt, '2026-12-01');
  assert.deepEqual(picked.models.map(m => [m.id, m.logo]), [['a', 'logos/known.webp'], ['b', undefined]]);
});
