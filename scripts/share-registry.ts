// Keep the share registry (src/lib/shareRegistry.ts) in step with what the Toy ships.
//
//   bun scripts/share-registry.ts          → append new models, template items and template versions to src/data/share-registry.json
//   bun scripts/share-registry.ts --check  → fail if an entry already committed was changed, removed or reordered
//
// Run by `bun run templates` and `bun run build`; commit the file with the release that ships it, or links made by
// that release cannot be told apart from a later, different append.
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {z} from 'zod';
import {colorAt, TIER_PRESETS} from '../src/lib/board.ts';
import {AI_TEMPLATE_ID, TOY_AUTHOR} from '../src/lib/constants.ts';
import {AI_TITLE} from '../src/lib/builtins.ts';
import {appendOnlyErrors, entryText, extendRegistry, formatRegistry, registryErrors, registryFileSchema} from '../src/lib/shareRegistry.ts';
import type {BoardCandidate, RegistryEntry} from '../src/lib/shareRegistry.ts';
import {buildTemplates} from './build-templates.ts';

export const REGISTRY = 'src/data/share-registry.json';
const modelsSchema = z.array(z.object({name: z.string(), icon: z.string().optional(), logo: z.string().optional(), flagship: z.boolean().optional()}));

const missing = (e: unknown) => z.object({code: z.literal('ENOENT')}).safeParse(e).success;
async function readJson(file: string) {
  try { return JSON.parse(await readFile(file, 'utf8')) as unknown; } catch (e) { if (missing(e)) return undefined; throw e; }
}
export async function readRegistry(root: string): Promise<RegistryEntry[]> {
  const raw = await readJson(join(root, REGISTRY));
  return raw === undefined ? [] : registryFileSchema.parse(raw).entries;
}
function committed(root: string, rev: string): RegistryEntry[] | null {
  try {
    const text = execFileSync('git', ['show', `${rev}:./${REGISTRY}`], {cwd: root, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8'});
    return registryFileSchema.parse(JSON.parse(text)).entries;
  } catch { return null; }
}

/** The registry must extend the last two commits, and agree with origin/main on the entries both have. */
export function historyErrors(root: string, entries: readonly RegistryEntry[]): string[] {
  const errors: string[] = [];
  for (const [rev, label] of [['HEAD', '上次提交'], ['HEAD^1', '上上次提交']] as const) {
    const earlier = committed(root, rev);
    if (earlier) errors.push(...appendOnlyErrors(earlier, entries, label));
  }
  const main = committed(root, 'origin/main');
  if (main) {
    const both = Math.min(main.length, entries.length);
    const diverged = appendOnlyErrors(main.slice(0, both), entries.slice(0, both), ' origin/main ');
    if (diverged.length) errors.push(`${diverged[0]}；先 rebase 到 origin/main，再 bun run templates 重新生成`);
  }
  return errors;
}

/** Everything this checkout ships that a share code may name: tier presets, models, the AI template, community templates. */
export async function shipped(root: string) {
  const models = [
    ...modelsSchema.parse(await readJson(join(root, 'src/data/models.json')) ?? []),
    ...modelsSchema.parse(await readJson(join(root, 'src/data/extra-models.json')) ?? []),
  ].map(({name, icon, logo, flagship}) => ({name, ...(icon && {icon}), ...(logo && {logo}), flagship}));
  const {templates, errors} = await buildTemplates({root, check: true});
  if (errors.length) throw Error(`社区模板有问题，先修好（bun run templates 查看）：\n${errors.join('\n')}`);
  const preset = (labels: readonly string[]) => labels.map((label, i) => ({label, color: colorAt(i)}));
  const item = ({flagship: _, ...it}: (typeof models)[number]) => it;
  const boards: BoardCandidate[] = [
    {template: AI_TEMPLATE_ID, title: AI_TITLE, tiers: preset(TIER_PRESETS.classic), items: models.filter(m => m.flagship).map(item), author: TOY_AUTHOR.name, bilibili: TOY_AUTHOR.bilibili},
    ...templates.map(({id, template}) => ({template: id, title: template.title, tiers: template.tiers, items: template.items.map(({tier: _, ...it}) => it), author: template.author, bilibili: template.bilibili})),
  ];
  return {tierSets: Object.values(TIER_PRESETS).map(preset), items: models.map(item), boards};
}

export async function updateRegistry({root = process.cwd(), check = false} = {}) {
  const entries = await readRegistry(root);
  const errors = [...registryErrors(entries), ...historyErrors(root, entries)];
  const next = extendRegistry(entries, await shipped(root));
  const added = next.slice(entries.length);
  if (!check && !errors.length && added.length) await writeFile(join(root, REGISTRY), formatRegistry(next));
  return {errors, added};
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const {errors, added} = await updateRegistry({check});
  if (errors.length) {
    console.error(`❌ ${errors.join('\n')}`);
    process.exit(1);
  }
  if (check) {
    if (added.length) console.warn(`⚠️ share-registry.json 还差 ${added.length} 条（bun run templates 追加）。已有链接不受影响，只是这些内容的新链接长一些`);
    console.log('✅ share-registry.json 只在末尾追加过');
  } else console.log(added.length ? `✅ share-registry.json 追加了 ${added.length} 条，随这次发布一起提交：\n${added.slice(0, 5).map(entryText).join('\n')}${added.length > 5 ? '\n…' : ''}` : '✅ share-registry.json 已是最新');
}
