import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {decodeShare, encodeShare} from '../src/lib/shareCode.ts';
import {normalizeTemplate} from '../src/lib/template.ts';
import type {Template} from '../src/lib/template.ts';
import {HANZI} from '../src/lib/hanzi.ts';
import {appendOnlyErrors, extendRegistry, registryErrors, registryFileSchema} from '../src/lib/shareRegistry.ts';
import type {RegistryEntry} from '../src/lib/shareRegistry.ts';
import {templateIdSchema} from '../src/lib/ids.ts';
import {exampleBoards} from './shareBoards.ts';
import {must} from './helpers.ts';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const registry = registryFileSchema.parse(JSON.parse(readFileSync(new URL('../src/data/share-registry.json', import.meta.url), 'utf8'))).entries;
/** Items in the order a board holds them: each tier's in turn, then the unplaced ones. */
const grouped = (tpl: Template) => ({...tpl, items: [...tpl.tiers.flatMap((_, i) => tpl.items.filter(it => it.tier === i)), ...tpl.items.filter(it => it.tier == null)]});
const tpl = (raw: unknown) => must(normalizeTemplate(raw).template);

test('the four kinds of board round-trip, and their codes stay short', async () => {
  const limits: Record<string, number> = {ai: 40, drinks: 30, 'programming-languages': 30, snacks: 130};
  for (const [name, {template, credit}] of Object.entries(exampleBoards())) {
    const code = await encodeShare(template, credit);
    assert.match(code, /^[bc][A-Za-z0-9_-]+$/);
    assert.ok(code.length <= must(limits[name]), `${name}: ${code.length} chars`);
    const back = await decodeShare(code);
    assert.deepEqual(back.template, template, name);
    assert.deepEqual(back.credit, credit, name);
  }
});

test('edits on top of a shipped template, and text outside the character table, round-trip', async () => {
  const {ai, drinks} = exampleBoards();
  const cases: {template: Template; credit?: (typeof ai)['credit']}[] = [
    // AI board, retitled, tiers switched to a preset, one model dropped, one typed in, one unplaced
    {template: {...ai.template, title: '我的 AI 榜', tiers: tpl({title: 'x', tiers: 'cn', items: [{name: 'x'}]}).tiers,
      items: [...ai.template.items.slice(1).map(it => ({...it, tier: Math.min(must(it.tier), 4)})), {name: '自研模型 X', emoji: '🤖', tier: 0}, {name: 'GPT-2', icon: 'openai'}]}, credit: ai.credit},
    // A community board shared without placements, credit by someone else
    {template: {...drinks.template, items: drinks.template.items.map(({tier: _, ...it}) => it)}, credit: {template: templateIdSchema.parse('drinks'), author: '别人', bilibili: '0042'}},
    // Typed by hand: custom colors, rare characters, emoji sequences, ASCII, long text
    {template: tpl({title: '𠮷野家 vs 龘 ✨', tiers: [{label: '最爱', color: '#123ABC'}, '还行', {label: 'Tier 3', color: '#000000'}], items: [
      {name: '👩‍👩‍👧 一家人', emoji: '👨‍🍳', tier: 0}, {name: 'Hello, world!', tier: 2}, {name: '鱻'.repeat(60), tier: 1}, {name: 'MiniCPM', logo: 'logos/openbmb.webp'},
      {name: 'Python', asset: 'community/programming-languages/000000000000.webp'}, {name: 'café', icon: 'openai', tier: 0}]})},
  ];
  for (const {template, credit} of cases) {
    const back = await decodeShare(await encodeShare(template, credit));
    assert.deepEqual(back.template, grouped(template));
    assert.deepEqual(back.credit, credit);
  }
  // 200 typed items with repeats: deflate kicks in
  const many = tpl({title: '很多', tiers: 'classic', items: Array.from({length: 200}, (_, i) => ({name: `选手 ${i}`, emoji: '🔥', tier: i % 6}))});
  const code = await encodeShare(many);
  assert.deepEqual((await decodeShare(code)).template, grouped(many));
});

test('links made before the binary format still decode to the same board', async () => {
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures/share-legacy.json', import.meta.url), 'utf8')) as {name: string; code: string; template: unknown; credit?: unknown}[];
  assert.ok(fixtures.length >= 7);
  for (const {name, code, template, credit} of fixtures) {
    assert.match(code, /^[zj]/);
    const back = await decodeShare(code);
    assert.deepEqual(back.template, template, name);
    assert.deepEqual(back.credit, credit, name);
  }
});

/** A code that claims to rely on `relied` registry entries (k=5 chunks, then a 16-bit checksum and payload). */
function header(relied: number, rest = '0'.repeat(40)) {
  let bits = '', value = relied;
  do { bits += (value % 32).toString(2).padStart(5, '0') + (value >= 32 ? '1' : '0'); value = Math.floor(value / 32); } while (value > 0);
  bits += rest;
  bits = bits.padEnd(Math.ceil(bits.length / 6) * 6, '0');
  return 'b' + Array.from({length: bits.length / 6}, (_, i) => B64[parseInt(bits.slice(i * 6, i * 6 + 6), 2)]).join('');
}

test('a code relying on registry entries this build lacks asks for a refresh', async () => {
  await assert.rejects(decodeShare(header(registry.length + 1)), /刷新/);
  await assert.rejects(decodeShare(header(registry.length + 5000)), /刷新/);
  // Within range but not what the sender had (checksum mismatch): corrupt, never a different board
  await assert.rejects(decodeShare(header(registry.length)), /损坏/);
});

test('garbage, truncated and altered codes are rejected', async () => {
  const {ai, snacks} = exampleBoards();
  for (const code of ['b', 'bA', 'bAAAA', 'b!!!!', 'b====', 'cAAAA', 'c!!', 'q123', 'zzzz', 'jxyz']) await assert.rejects(decodeShare(code), /损坏|不完整/, code);
  for (const {template, credit} of [ai, snacks]) {
    const code = await encodeShare(template, credit);
    await assert.rejects(decodeShare(code.slice(0, -1)), /损坏/);
    await assert.rejects(decodeShare(code + 'A'), /损坏/);
    // Every single-character change: rejected, never a different ranking
    for (let i = 1; i < code.length; i++) {
      const swapped = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
      await assert.rejects(decodeShare(swapped), /损坏|刷新/, `position ${i}`);
    }
  }
});

test('the character table is frozen', () => {
  assert.equal(HANZI.length, 4000);
  assert.equal(new Set(HANZI).size, 4000);
  assert.equal(createHash('sha256').update(HANZI).digest('hex'), '9d11c65bfb620b7608402b897c224502cac443fed233e005a6a846b9bb51090e');
});

test('registry: only appends, and reports any other change', () => {
  const a: RegistryEntry = ['i', 'A', '', '', '', ''], b: RegistryEntry = ['i', 'B', '', '', '', ''];
  assert.deepEqual(appendOnlyErrors([a], [a, b]), []);
  assert.match(must(appendOnlyErrors([a, b], [a])[0]), /少了/);
  assert.match(must(appendOnlyErrors([a, b], [b, a])[0]), /第 0 条/);
  assert.match(must(appendOnlyErrors([a], [['i', 'A', '🔥', '', '', ''], b])[0]), /第 0 条/);

  const tiers = [{label: 'S', color: '#ff7f7f'}];
  const v1 = extendRegistry([], {boards: [{template: 'snacks', title: '零食', tiers, items: [{name: '薯片'}, {name: '辣条'}]}]});
  assert.equal(v1.length, 4); // tier set, 2 items, board
  // The template gets an item: earlier entries stay put, the new version is a new board entry reusing old items
  const v2 = extendRegistry(v1, {boards: [{template: 'snacks', title: '零食', tiers, items: [{name: '薯片'}, {name: '辣条'}, {name: '果冻'}]}]});
  assert.deepEqual(v2.slice(0, 4), v1);
  assert.deepEqual(v2.slice(4), [['i', '果冻', '', '', '', ''], ['b', 'snacks', '零食', 0, [1, 2, 4], '', '']]);
  assert.equal(extendRegistry(v2, {boards: [{template: 'snacks', title: '零食', tiers, items: [{name: '薯片'}]}], items: [{name: '辣条'}]}).length, 7);
  assert.deepEqual(registryErrors(v2), []);
  assert.equal(registryErrors([['b', 'x', 'x', 0, [], '', '']]).length, 1);
});

test('the committed registry is well-formed', () => {
  assert.deepEqual(registryErrors(registry), []);
  assert.ok(registry.some(e => e[0] === 'b' && e[1] === 'ai-models'));
});
