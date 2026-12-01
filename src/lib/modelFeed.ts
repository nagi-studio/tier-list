// The model list also lives on a CDN, refreshed daily by .github/workflows/sync-models.yml.
// The Toy opens with whichever list is newer, the bundled one or the one saved on the last visit, and fetches
// the CDN copy in the background for next time, so opening it never waits on the network.
import {z} from 'zod';
import {modelIdSchema} from './ids';
import {itemSchema} from './board.ts';

export const modelSchema = itemSchema.omit({id: true, catalogId: true}).extend({id: modelIdSchema, provider: z.string(), date: z.string()});
export type Model = z.infer<typeof modelSchema>;
export const sourceSchema = z.object({
  collectedAt: z.string(),
  sources: z.array(z.object({title: z.string(), url: z.url(), accessedAt: z.string()})),
  extras: z.string().optional(),
  flagshipRule: z.string(), counts: z.object({models: z.number(), flagships: z.number(), scored: z.number()}),
});
export const feedSchema = z.object({models: z.array(modelSchema).min(1), source: sourceSchema});
export type Feed = z.infer<typeof feedSchema>;

export const FEED_KEY = 'tier-list:model-feed';
// Ordered by a Globalping test from mainland China (2026-12): gcore 8/8, fastly 8/8, cdn 6/8.
const FEED_BASES = ['https://gcore.jsdelivr.net', 'https://fastly.jsdelivr.net', 'https://cdn.jsdelivr.net'].map(host => `${host}/gh/nagi-studio/tier-list@main/src/data/`);

/**
 * The saved feed when it is valid and newer than the bundled one, else the bundled one. Logos only exist for
 * providers the bundle ships a file for, so a saved model pointing at any other logo falls back to its letter.
 */
export function pickFeed(bundled: Feed, saved: unknown): Feed {
  const parsed = feedSchema.safeParse(saved);
  if (!parsed.success || parsed.data.source.collectedAt <= bundled.source.collectedAt) return bundled;
  const shipped = new Set(bundled.models.map(m => m.logo));
  return {...parsed.data, models: parsed.data.models.map(({logo, ...m}) => logo && shipped.has(logo) ? {...m, logo} : m)};
}

export function readSavedFeed(): unknown {
  try {
    const raw = localStorage.getItem(FEED_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch { return undefined; }
}

const getJson = async (url: string) => {
  const res = await fetch(url, {cache: 'no-cache', signal: AbortSignal.timeout(10_000)});
  if (!res.ok) throw Error(`${res.status} ${url}`);
  return res.json() as Promise<unknown>;
};

/** Save the CDN's model list for the next visit when it is newer than `current`. Failures are silent. */
export async function refreshFeed(current: string) {
  for (const base of FEED_BASES) {
    try {
      const source = sourceSchema.parse(await getJson(`${base}models-source.json`));
      if (source.collectedAt <= current) continue; // CDN nodes can lag hours behind each other
      const feed = feedSchema.parse({models: await getJson(`${base}models.json`), source});
      if (feed.models.length !== source.counts.models) continue; // the two files came from different syncs
      localStorage.setItem(FEED_KEY, JSON.stringify(feed));
      return;
    } catch { /* try the next CDN host; offline or blocked just keeps the current list */ }
  }
}
