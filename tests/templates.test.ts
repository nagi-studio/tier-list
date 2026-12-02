import {must} from './helpers';
import {afterEach, test} from 'bun:test';
import assert from 'node:assert/strict';
import {initialState, allItems} from '../src/lib/board.ts';
import {aiCredit, AI_TITLE, builtinCards, community, resolveTemplate} from '../src/lib/builtins.ts';
import {creditFor} from '../src/lib/community.ts';
import {flagships, models} from '../src/lib/catalog.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const stubFetch = (respond: (url: string) => Response) => {
  globalThis.fetch = (async (input: string | URL | Request) => respond(String(input))) as typeof fetch;
};
const current = () => initialState(models);

test('every built-in card resolves', async () => {
  for (const card of builtinCards) assert.ok(await resolveTemplate(card.id));
});

test('the AI template keeps the current tiers and loads the flagships with the Toy author credit', async () => {
  const board = current(), t = await resolveTemplate(must(builtinCards[0]).id);
  assert.equal(t.title, AI_TITLE);
  assert.equal(t.count, flagships.length);
  assert.deepEqual(t.credit, aiCredit);
  const next = t.toBoard(board);
  assert.deepEqual(next.rows.map(r => r.id), board.rows.map(r => r.id));
  assert.equal(next.pool.length, flagships.length);
  assert.deepEqual(next.credit, aiCredit);
});

test('the blank template empties every tier and carries no credit', async () => {
  const board = current(), t = await resolveTemplate('blank');
  assert.equal(t.count, 0);
  assert.equal(t.credit, undefined);
  const next = t.toBoard(board);
  assert.equal(next.title, '我的 Tier List');
  assert.equal(allItems({...board, ...next}).length, 0);
  assert.equal(next.credit, undefined);
});

test('a community template downloads its JSON and credits its author', async () => {
  const entry = must(community[0]);
  let asked = '';
  stubFetch(url => { asked = url; return Response.json({title: '奶茶', tiers: 'cn', items: [{name: '蜜雪冰城', emoji: '🍦'}, {name: '喜茶', tier: 0}]}); });
  const t = await resolveTemplate(entry.id);
  assert.ok(asked.endsWith(`community/${entry.id}.json`));
  assert.equal(t.title, '奶茶');
  assert.equal(t.count, 2);
  assert.deepEqual(t.credit, creditFor(entry));
  const next = t.toBoard(current());
  assert.equal(next.rows.length, 5);
  assert.equal(must(next.rows[0]).items.length, 1);
  assert.deepEqual(next.credit, creditFor(entry));
});

test('unknown ids and failed downloads reject with readable messages', async () => {
  await assert.rejects(resolveTemplate('no-such-template'), /不存在或已下架/);
  stubFetch(() => new Response('', {status: 404}));
  await assert.rejects(resolveTemplate(must(community[0]).id), /模板加载失败/);
});
