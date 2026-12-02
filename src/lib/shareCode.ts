// Share codes: the whole template rides in the link (?t=<code>), so they must be short.
//
//   encodeShare(template, credit?) → code      decodeShare(code) → {template, credit?}
//
// Current format, marker `b` (bits as base64url) or `c` (the same bits, deflate-raw, when that is shorter):
//   L            how many registry entries the code relies on (src/data/share-registry.json, append-only)
//   check        16-bit checksum of those L entries plus the payload: a corrupt code, or one decoded against a
//                registry that differs from the sender's, fails instead of showing a different ranking
//   payload      an optional base board from the registry (a template as it shipped), then title, tiers and credit
//                ("same as base" bits or literals), then items grouped by tier: base items as positions among the
//                ones not yet placed, others as registry refs or literals
// Text is written as 12-bit codes from a frozen table of common characters (hanzi.ts), as UTF-8, or as 7-bit ASCII,
// whichever is shortest. Older markers stay readable: `z` (deflate-raw compact JSON) and `j` (plain compact JSON).
import {z} from 'zod';
import {colorAt, creditSchema} from './board.ts';
import type {Credit} from './board.ts';
import {LIMITS, normalizeTemplate} from './template.ts';
import type {Template, TemplateOptions} from './template.ts';
import {entryText, itemEntry, registryFileSchema, tiersEntry} from './shareRegistry.ts';
import type {RegistryEntry} from './shareRegistry.ts';

const CORRUPT = '分享链接已损坏，没法读取';
const NEWER = '这个分享链接来自新版本，刷新页面后再打开';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// ── Tables: the registry and the character table, loaded on first use so the main bundle stays small ──
type ItemEntry = Extract<RegistryEntry, ['i', ...unknown[]]>;
type BoardEntry = Extract<RegistryEntry, ['b', ...unknown[]]>;
type Tables = {
  entries: RegistryEntry[]; refs: Map<string, number>; boards: number[];
  /** FNV-1a state after entries [0, n): the checksum of a code that relies on n entries starts from prefix[n]. */
  prefix: Uint32Array;
  chars: string; codes: Map<string, number>;
};
let tables: Promise<Tables> | undefined;
const loadTables = () => tables ??= (async () => {
  const [{default: raw}, {HANZI}] = await Promise.all([import('../data/share-registry.json'), import('./hanzi.ts')]);
  const {entries} = registryFileSchema.parse(raw);
  const prefix = new Uint32Array(entries.length + 1), utf8 = new TextEncoder();
  prefix[0] = FNV_OFFSET;
  entries.forEach((e, i) => { prefix[i + 1] = fnv(prefix[i] ?? 0, utf8.encode(`${entryText(e)}\n`)); });
  // 0–94 printable ASCII, 95 escape (a raw code point follows), 96… the frozen character table.
  const chars = Array.from({length: 95}, (_, i) => String.fromCharCode(32 + i)).join('') + '\0' + HANZI;
  return {
    entries, prefix, chars, codes: new Map([...chars].map((c, i) => [c, i] as const).filter(([c]) => c !== '\0')),
    refs: new Map(entries.map((e, i) => [entryText(e), i] as const).toReversed()), // first position wins
    boards: entries.flatMap((e, i) => e[0] === 'b' ? [i] : []),
  };
})().catch(e => { tables = undefined; throw e; });

const FNV_OFFSET = 0x811c9dc5;
function fnv(state: number, bytes: Iterable<number>) {
  let h = state;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h;
}
function checksum(t: Tables, relied: number, payload: readonly number[]) {
  const bytes = [payload.length >>> 8 & 255, payload.length & 255];
  for (let i = 0; i < payload.length; i += 8) bytes.push(payload.slice(i, i + 8).reduce((b, bit, j) => b | bit << (7 - j), 0));
  const h = fnv(t.prefix[relied] ?? 0, bytes);
  return (h ^ h >>> 16) & 0xffff;
}

// ── Bits ──
const widthFor = (n: number) => n <= 1 ? 0 : 32 - Math.clz32(n - 1);
class Writer {
  bits: number[] = [];
  put(value: number, width: number) { for (let i = width - 1; i >= 0; i--) this.bits.push(Math.floor(value / 2 ** i) % 2); }
  flag(on: boolean) { this.bits.push(on ? 1 : 0); return on; }
  /** k-bit chunks, least significant first, each followed by a "more" bit. */
  uint(value: number, k: number) {
    let rest = value;
    do { this.put(rest % 2 ** k, k); rest = Math.floor(rest / 2 ** k); this.flag(rest > 0); } while (rest > 0);
  }
}
class Reader {
  pos = 0;
  constructor(readonly bits: readonly number[]) {}
  get(width: number) {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const bit = this.bits[this.pos++];
      if (bit === undefined) throw Error(CORRUPT);
      value = value * 2 + bit;
    }
    return value;
  }
  flag() { return this.get(1) === 1; }
  uint(k: number, max: number) {
    let value = 0, scale = 1;
    for (;;) {
      value += this.get(k) * scale;
      scale *= 2 ** k;
      if (!this.flag()) break;
      if (scale > max) throw Error(CORRUPT);
    }
    if (value > max) throw Error(CORRUPT);
    return value;
  }
}

// ── Text ──
const MAX_TEXT = 200;
const uintBits = (n: number, k: number) => { const w = new Writer(); w.uint(n, k); return w.bits.length; };
function writeText(w: Writer, t: Tables, text: string) {
  const chars = [...text], bytes = new TextEncoder().encode(text), lenBits = (n: number) => uintBits(n, 3);
  const table = 1 + lenBits(chars.length) + chars.reduce((n, c) => n + (t.codes.has(c) ? 12 : 33), 0);
  const ascii = chars.every(c => c < '\x80') ? 2 + lenBits(chars.length) + 7 * chars.length : Infinity;
  const raw = 2 + lenBits(bytes.length) + 8 * bytes.length;
  if (table <= raw && table <= ascii) {
    w.flag(false);
    w.uint(chars.length, 3);
    for (const c of chars) {
      const code = t.codes.get(c);
      if (code !== undefined) w.put(code, 12);
      else { w.put(95, 12); w.put(c.codePointAt(0) ?? 0, 21); }
    }
  } else if (ascii < raw) {
    w.put(3, 2);
    w.uint(chars.length, 3);
    for (const c of chars) w.put(c.charCodeAt(0), 7);
  } else {
    w.put(2, 2);
    w.uint(bytes.length, 3);
    for (const b of bytes) w.put(b, 8);
  }
}
function readText(r: Reader, t: Tables) {
  if (!r.flag()) {
    let out = '';
    for (let n = r.uint(3, MAX_TEXT); n > 0; n--) {
      const code = r.get(12);
      if (code === 95) {
        const point = r.get(21);
        if (point > 0x10ffff || (point >= 0xd800 && point < 0xe000)) throw Error(CORRUPT);
        out += String.fromCodePoint(point);
      } else out += t.chars[code] ?? (() => { throw Error(CORRUPT); })();
    }
    return out;
  }
  if (r.flag()) return Array.from({length: r.uint(3, MAX_TEXT)}, () => String.fromCharCode(r.get(7))).join('');
  const bytes = Uint8Array.from({length: r.uint(3, MAX_TEXT * 4)}, () => r.get(8));
  try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { throw Error(CORRUPT); }
}

// ── Payload ──
type Item = Template['items'][number];
const itemKey = (it: Item) => entryText(itemEntry(it));
const tiersKey = (tiers: Template['tiers']) => entryText(tiersEntry(tiers));
const asItem = ([, name, emoji, icon, asset, logo]: ItemEntry) => ({name, ...(emoji && {emoji}), ...(icon && {icon}), ...(asset && {asset}), ...(logo && {logo})});
const asTiers = (entry: RegistryEntry | undefined) => entry?.[0] === 't' ? entry[1].map(([label, color]) => ({label, color})) : undefined;
const sameCredit = (base: BoardEntry, c: Credit) => c.template === base[1] && (c.author ?? '') === base[5] && (c.bilibili ?? '') === base[6];

/**
 * Write the payload against `relied` registry entries (refs are written in widthFor(relied) bits) and return the
 * highest entry it referred to, so the caller can rerun it with the smallest `relied`.
 */
function writePayload(w: Writer, t: Tables, relied: number, tpl: Template, credit: Credit | undefined, baseAt: number | undefined) {
  let highest = -1;
  const ref = (at: number) => { highest = Math.max(highest, at); w.put(at, widthFor(relied)); };
  const base = baseAt === undefined ? undefined : t.entries[baseAt] as BoardEntry;
  if (relied > 0 && w.flag(baseAt !== undefined) && baseAt !== undefined) ref(baseAt);

  if (!base || !w.flag(tpl.title === base[2])) writeText(w, t, tpl.title);

  const tiers = tiersKey(tpl.tiers);
  if (!base || !w.flag(tiers === entryText(t.entries[base[3]] as RegistryEntry))) {
    const at = t.refs.get(tiers);
    if (relied > 0 && w.flag(at !== undefined) && at !== undefined) ref(at);
    else {
      w.uint(tpl.tiers.length - 1, 3);
      tpl.tiers.forEach((tier, i) => {
        writeText(w, t, tier.label);
        if (w.flag(tier.color !== colorAt(i))) w.put(parseInt(tier.color.slice(1), 16), 24);
      });
    }
  }

  if (w.flag(credit !== undefined) && credit) {
    if (!base || !w.flag(sameCredit(base, credit))) {
      writeText(w, t, credit.template);
      if (w.flag(!!credit.author)) writeText(w, t, credit.author ?? '');
      if (w.flag(!!credit.bilibili)) { w.uint((credit.bilibili ?? '').length, 3); for (const d of credit.bilibili ?? '') w.put(Number(d), 4); }
    }
  }

  const remaining = base ? [...base[4]] : [];
  const refOf = (it: Item) => t.refs.get(itemKey(it));
  const extras = base ? w.flag(tpl.items.some(it => !remaining.includes(refOf(it) ?? -1))) : true;
  const writeItem = (it: Item) => {
    const at = refOf(it), pos = at === undefined ? -1 : remaining.indexOf(at);
    if (base && extras) w.flag(pos >= 0);
    if (base && pos >= 0) { w.put(pos, widthFor(remaining.length)); remaining.splice(pos, 1); return; }
    if (relied > 0 && w.flag(at !== undefined) && at !== undefined) { ref(at); return; }
    writeText(w, t, it.name);
    for (const field of ['emoji', 'icon', 'asset', 'logo'] as const) if (w.flag(!!it[field])) writeText(w, t, it[field] ?? '');
  };
  tpl.tiers.forEach((_, i) => {
    const group = tpl.items.filter(it => it.tier === i);
    w.uint(group.length, 3);
    group.forEach(writeItem);
  });
  const pool = tpl.items.filter(it => it.tier == null);
  // The usual pool: whatever base items are left, in their original order.
  if (base && w.flag(pool.length === remaining.length && pool.every((it, i) => refOf(it) === remaining[i]))) return highest;
  w.uint(pool.length, 3);
  pool.forEach(writeItem);
  return highest;
}

function readPayload(r: Reader, t: Tables, relied: number) {
  const entry = (kind: RegistryEntry[0]) => {
    const at = r.get(widthFor(relied)), found = t.entries[at];
    if (at >= relied || found?.[0] !== kind) throw Error(CORRUPT);
    return found;
  };
  const base = relied > 0 && r.flag() ? entry('b') as BoardEntry : undefined;
  const title = base && r.flag() ? base[2] : readText(r, t);
  let tiers = base && r.flag() ? asTiers(t.entries[base[3]]) : undefined;
  if (!tiers && relied > 0 && r.flag()) tiers = asTiers(entry('t'));
  tiers ??= Array.from({length: r.uint(3, LIMITS.tiers - 1) + 1}, (_, i) => {
    const label = readText(r, t);
    return {label, color: r.flag() ? `#${r.get(24).toString(16).padStart(6, '0')}` : colorAt(i)};
  });
  if (!tiers) throw Error(CORRUPT);

  let credit: unknown;
  if (r.flag()) {
    if (base && r.flag()) credit = {template: base[1], ...(base[5] && {author: base[5]}), ...(base[6] && {bilibili: base[6]})};
    else {
      const template = readText(r, t), author = r.flag() ? readText(r, t) : undefined;
      const bilibili = r.flag() ? Array.from({length: r.uint(3, 19)}, () => r.get(4)).join('') : undefined;
      credit = {template, ...(author && {author}), ...(bilibili && {bilibili})};
    }
  }

  const remaining = base ? base[4].map(at => asItem(t.entries[at] as ItemEntry)) : [];
  const extras = base ? r.flag() : true;
  const items: Record<string, unknown>[] = [];
  const readItem = (tier?: number) => {
    let item;
    if (base && (!extras || r.flag())) {
      [item] = remaining.splice(r.get(widthFor(remaining.length)), 1);
      if (!item) throw Error(CORRUPT);
    } else if (relied > 0 && r.flag()) item = asItem(entry('i') as ItemEntry);
    else {
      const name = readText(r, t), fields: Record<string, string> = {};
      for (const field of ['emoji', 'icon', 'asset', 'logo'] as const) if (r.flag()) fields[field] = readText(r, t);
      item = {name, ...fields};
    }
    if (items.length >= LIMITS.items) throw Error(CORRUPT);
    items.push({...item, ...(tier !== undefined && {tier})});
  };
  tiers.forEach((_, i) => { for (let n = r.uint(3, LIMITS.items); n > 0; n--) readItem(i); });
  if (base && r.flag()) remaining.splice(0).forEach(it => items.push(it));
  else for (let n = r.uint(3, LIMITS.items); n > 0; n--) readItem();
  return {raw: {title, tiers, items}, credit};
}

// ── Code strings ──
function toChars(bits: readonly number[]) {
  let out = '';
  for (let i = 0; i < bits.length; i += 6) out += B64[bits.slice(i, i + 6).reduce((v, bit, j) => v | bit << (5 - j), 0)];
  return out;
}
function fromChars(text: string) {
  return [...text].flatMap(c => {
    const v = B64.indexOf(c);
    if (v < 0) throw Error(CORRUPT);
    return [5, 4, 3, 2, 1, 0].map(j => v >> j & 1);
  });
}
const toBytes = (bits: readonly number[]) => Uint8Array.from({length: bits.length / 8}, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((b, bit, j) => b | bit << (7 - j), 0));
const toB64url = (bytes: Uint8Array) => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Header (relied, checksum) and payload, padded with zeros to a multiple of `unit` bits. */
function frame(t: Tables, relied: number, payload: readonly number[], unit: number) {
  const head = new Writer();
  head.uint(relied, 5);
  const padded = [...payload, ...Array<number>((unit - (head.bits.length + 16 + payload.length) % unit) % unit).fill(0)];
  head.put(checksum(t, relied, padded), 16);
  return [...head.bits, ...padded];
}

export async function encodeShare(tpl: Template, credit?: Credit): Promise<string> {
  const t = await loadTables();
  // Try every shipped template board as the base (and none); keep the shortest.
  let best: {bits: number[]; relied: number; cost: number} | undefined;
  for (const baseAt of [undefined, ...t.boards]) {
    const highest = writePayload(new Writer(), t, t.entries.length, tpl, credit, baseAt);
    const w = new Writer();
    writePayload(w, t, highest + 1, tpl, credit, baseAt);
    const cost = w.bits.length + uintBits(highest + 1, 5);
    if (!best || cost < best.cost) best = {bits: w.bits, relied: highest + 1, cost};
  }
  if (!best) throw Error('生成链接失败');
  const plain = `b${toChars(frame(t, best.relied, best.bits, 6))}`;
  if (typeof CompressionStream !== 'function') return plain;
  const packed = `c${toB64url(await pipe(toBytes(frame(t, best.relied, best.bits, 8)), new CompressionStream('deflate-raw')))}`;
  return packed.length < plain.length ? packed : plain;
}

async function decodeBits(code: string) {
  let bits: number[];
  if (code[0] === 'b') bits = fromChars(code.slice(1));
  else {
    try { bits = [...await pipe(fromB64url(code.slice(1)), new DecompressionStream('deflate-raw'))].flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(j => b >> j & 1)); }
    catch { throw Error(CORRUPT); }
  }
  let t: Tables;
  try { t = await loadTables(); } catch { throw Error('分享链接读取失败，请检查网络后重试'); }
  const r = new Reader(bits), relied = r.uint(5, 2 ** 24);
  if (relied > t.entries.length) throw Error(NEWER);
  const check = r.get(16), payload = bits.slice(r.pos);
  if (checksum(t, relied, payload) !== check) throw Error(CORRUPT);
  const body = new Reader(payload), result = readPayload(body, t, relied);
  if (payload.length - body.pos >= (code[0] === 'b' ? 6 : 8)) throw Error(CORRUPT);
  return result;
}

// Compact JSON (markers z and j), what links made before the binary format hold.
const compactSchema = z.object({
  c: z.tuple([z.string(), z.string(), z.string()]).optional(),
  t: z.string(), r: z.array(z.tuple([z.string(), z.string()])),
  // The 6th slot (logo) was added later; links made before it have 5.
  i: z.array(z.tuple([z.string(), z.string(), z.string(), z.string(), z.number()], z.string())),
});
async function decodeCompact(value: string) {
  try {
    const bytes = fromB64url(value.slice(1));
    const json = value[0] === 'z' ? new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'))) : new TextDecoder().decode(bytes);
    const c = compactSchema.parse(JSON.parse(json));
    const raw = {
      title: c.t, tiers: c.r.map(([label, color]) => ({label, color: `#${color}`})),
      items: c.i.map(([name, emoji, icon, asset, tier, logo]) => ({name, ...(emoji && {emoji}), ...(icon && {icon}), ...(asset && {asset}), ...(logo && {logo}), ...(tier >= 0 && {tier})})),
    };
    const [template, author, bilibili] = c.c ?? [];
    return {raw, credit: c.c && {template, ...(author && {author}), ...(bilibili && {bilibili})}};
  } catch { throw Error(CORRUPT); }
}

/** Decode a share code. A malformed credit is dropped rather than failing the whole link. */
export async function decodeShare(code: unknown, options?: TemplateOptions): Promise<{template: Template; credit?: Credit}> {
  const parsedCode = z.string().min(2).max(20000).safeParse(code);
  if (!parsedCode.success) throw Error('分享链接不完整');
  const value = parsedCode.data, marker = value[0];
  const decoded = marker === 'b' || marker === 'c' ? await decodeBits(value)
    : marker === 'z' || marker === 'j' ? await decodeCompact(value)
      : (() => { throw Error(CORRUPT); })();
  const {template, errors} = normalizeTemplate(decoded.raw, options);
  if (!template) throw Error(`分享的模板有问题：${errors[0]}`);
  const credit = creditSchema.safeParse(decoded.credit);
  return {template, ...(credit.success && {credit: credit.data})};
}
