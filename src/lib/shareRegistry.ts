// The share registry: everything a build ships (models, template items, tier sets, whole template boards) under a
// fixed position, so share codes can write a small number instead of the text. Positions are forever: the file is
// append-only (scripts/share-registry.ts adds, `bun run check` rejects any other change). An entry keeps everything
// a decoder needs, so a link still opens after the model or template it names is gone.
import {z} from 'zod';

const s = z.string(), ref = z.number().int().nonnegative();
export const registryEntrySchema = z.union([
  /** An item: name, emoji, icon, asset, logo ('' when absent). */
  z.tuple([z.literal('i'), s, s, s, s, s]),
  /** A tier set: [label, #rrggbb] per tier. */
  z.tuple([z.literal('t'), z.array(z.tuple([s, s])).min(1)]),
  /** A template board: template id, title, its tier set, its items (in order), credited author and UID ('' when absent). */
  z.tuple([z.literal('b'), s, s, ref, z.array(ref), s, s]),
]);
export type RegistryEntry = z.infer<typeof registryEntrySchema>;
export const registryFileSchema = z.object({about: s, entries: z.array(registryEntrySchema)});

const ABOUT = 'Append-only. Share links store positions in entries: never edit, remove or reorder one. New entries come from bun run templates; see src/lib/shareRegistry.ts.';

type ItemFields = {name: string; emoji?: string; icon?: string; asset?: string; logo?: string};
type TierFields = {label: string; color: string};
export const itemEntry = (it: ItemFields): RegistryEntry => ['i', it.name, it.emoji ?? '', it.icon ?? '', it.asset ?? '', it.logo ?? ''];
export const tiersEntry = (tiers: readonly TierFields[]): RegistryEntry => ['t', tiers.map(t => [t.label, t.color.toLowerCase()] as [string, string])];
/** Canonical text of an entry: identity for dedupe, and what the prefix checksum in share codes covers. */
export const entryText = (entry: RegistryEntry) => JSON.stringify(entry);

/** Problems with `current` given an earlier version of the file; [] when it only appended. */
export function appendOnlyErrors(earlier: readonly RegistryEntry[], current: readonly RegistryEntry[], label = '之前的版本'): string[] {
  const i = earlier.findIndex((entry, i) => current[i] === undefined || entryText(entry) !== entryText(current[i] as RegistryEntry));
  if (i < 0) return [];
  return [current[i] === undefined
    ? `share-registry.json 比${label}少了条目（第 ${i} 条起被删），只能在末尾追加`
    : `share-registry.json 第 ${i} 条和${label}不一样（${entryText(earlier[i] as RegistryEntry)} → ${entryText(current[i] as RegistryEntry)}），已发出的链接会读错，只能在末尾追加`];
}

/** Structural problems: references must point back to an earlier entry of the right kind. */
export function registryErrors(entries: readonly RegistryEntry[]): string[] {
  const errors: string[] = [];
  entries.forEach((entry, i) => {
    if (entry[0] !== 'b') return;
    if (entries[entry[3]]?.[0] !== 't' || entry[3] >= i) errors.push(`share-registry.json 第 ${i} 条的等级引用不对`);
    if (entry[4].some(r => entries[r]?.[0] !== 'i' || r >= i)) errors.push(`share-registry.json 第 ${i} 条的选手引用不对`);
  });
  return errors;
}

export type BoardCandidate = {template: string; title: string; tiers: readonly TierFields[]; items: readonly ItemFields[]; author?: string; bilibili?: string};
/** Append whatever `boards` and `items` need that the registry lacks; existing entries stay where they are. */
export function extendRegistry(entries: readonly RegistryEntry[], {tierSets = [], items = [], boards = []}: {tierSets?: readonly (readonly TierFields[])[]; items?: readonly ItemFields[]; boards?: readonly BoardCandidate[]}) {
  const out = [...entries], index = new Map(out.map((e, i) => [entryText(e), i]));
  const add = (entry: RegistryEntry) => {
    const key = entryText(entry), found = index.get(key);
    if (found !== undefined) return found;
    index.set(key, out.length);
    return out.push(entry) - 1;
  };
  tierSets.forEach(t => add(tiersEntry(t)));
  items.forEach(it => add(itemEntry(it)));
  for (const b of boards) {
    const tiers = add(tiersEntry(b.tiers)), refs = b.items.map(it => add(itemEntry(it)));
    add(['b', b.template, b.title, tiers, refs, b.author ?? '', b.bilibili ?? '']);
  }
  return out;
}

/** One entry per line, so diffs show exactly what was appended. */
export const formatRegistry = (entries: readonly RegistryEntry[]) =>
  `{"about": ${JSON.stringify(ABOUT)},\n"entries": [\n${entries.map(entryText).join(',\n')}\n]}\n`;
