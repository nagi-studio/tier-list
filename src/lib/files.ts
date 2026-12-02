import {toJpeg, toPng} from 'html-to-image';
import {boardSchema} from './board.ts';
import type {Board} from './board.ts';
import {saveImageInApp, SDK_IMAGE_LIMIT} from './toySdk.ts';

function download(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}

/**
 * Render a DOM node at 2× (the share card is 540 CSS px wide → 1080 px). PNG, unless it's too big for the SDK
 * (boards full of uploaded photos): then JPEG.
 */
async function renderImage(node: HTMLElement) {
  await document.fonts.ready;
  await Promise.all([...node.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
  const backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const png = await toPng(node, {pixelRatio: 2, backgroundColor});
  if (png.length <= SDK_IMAGE_LIMIT) return {dataUrl: png, ext: 'png'};
  return {dataUrl: await toJpeg(node, {pixelRatio: 2, backgroundColor, quality: 0.9}), ext: 'jpg'};
}

/**
 * Where the image went. `<a download>` does nothing inside the Bilibili app and lands in Files rather than Photos
 * on phones, so: the app's album (or its share panel), else the system share sheet on touch devices, else a
 * download on desktop. 'preview' means none of those were possible: show the image for a long-press save.
 */
export type ImageExport =
  | {via: 'album' | 'shared' | 'system-share' | 'downloaded' | 'cancelled'}
  | {via: 'preview'; dataUrl: string};

/**
 * A remote picture as a data URL, so the export never refetches it: html-to-image gives up on the whole image
 * when one picture fails to load. null when it can't be fetched (offline, refused, not an image).
 */
export async function inlineImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000)});
    const blob = await res.blob();
    if (!res.ok || !blob.type.startsWith('image/')) return null;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? Error('read failed'));
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}

/** `share`: the person asked to share rather than save, so prefer a share panel over the album. */
export async function exportImage(node: HTMLElement, title: string, {share = false} = {}): Promise<ImageExport> {
  const {dataUrl, ext} = await renderImage(node);
  const name = `${title || 'tier-list'}.${ext}`;
  const inApp = await saveImageInApp(dataUrl, {share});
  if (inApp) return {via: inApp};
  if (!matchMedia('(pointer: coarse)').matches) { download(dataUrl, name); return {via: 'downloaded'}; }
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], name, {type: blob.type});
  if (navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return {via: 'system-share'}; }
    catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return {via: 'cancelled'};
      // NotAllowedError: rendering took long enough that the tap no longer counts as a user gesture.
      console.warn({event: 'system_share_failed', error: e});
    }
  }
  return {via: 'preview', dataUrl};
}

export function exportJson(board: Board) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(board, null, 2)], {type: 'application/json'}));
  download(url, 'tier-studio.json');
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Parse a board JSON file; returns null if it isn't a valid export. */
export async function readBoardFile(file: File) {
  try {
    if (file.size > 8 * 1024 * 1024) return null;
    const board: unknown = JSON.parse(await file.text());
    const result = boardSchema.safeParse(board);
    return result.success ? result.data : null;
  } catch { return null; }
}
