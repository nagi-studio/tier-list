// Bilibili Toy SDK is loaded asynchronously; browsers outside Bilibili may never expose it.
import {z} from 'zod';

type Ability = 'checkInputSafety' | 'share' | 'getAuthorRelation' | 'getUserProfile' | 'saveImageToAlbum' | 'sharePicture';
export interface ToySdk {
  isSupport(ability: Ability): Promise<unknown>;
  checkInputSafety(input: {text: string; scene: string}): Promise<unknown>;
  share(input: {path: string}): Promise<unknown>;
  navigate(input: {type: 'space' | 'video'; id: string}): Promise<unknown>;
  getAuthorRelation(): Promise<unknown>;
  getUserProfile(): Promise<unknown>;
  saveImageToAlbum(input: {base64Data: string}): Promise<unknown>;
  sharePicture(input: {base64Data: string}): Promise<unknown>;
}
declare global { interface Window { toy?: ToySdk } }

const SDK_WAIT_MS = 5000;
/**
 * Resolves once the async SDK script has loaded, failed, or is absent. The script tag marks itself done
 * (index.html), because its load/error event may have fired before anyone listens; the timeout covers a hung
 * request so callers like export never wait forever.
 */
function sdkReady(): Promise<ToySdk | undefined> {
  const script = document.getElementById('toy-sdk');
  if (window.toy || !(script instanceof HTMLScriptElement) || script.dataset.done) return Promise.resolve(window.toy);
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); resolve(window.toy); };
    const timer = setTimeout(done, SDK_WAIT_MS);
    script.addEventListener('load', done, {once: true});
    script.addEventListener('error', done, {once: true});
  });
}

const supportResponseSchema = z.boolean();
/** Whether the SDK offers `ability`, waiting for the script first; false outside Bilibili. */
export async function supports(ability: Ability): Promise<boolean> {
  return !!await capable(ability);
}
/** The SDK, once loaded, if it offers `ability`; null otherwise. */
async function capable(ability: Ability): Promise<ToySdk | null> {
  const toy = await sdkReady();
  try {
    return toy && supportResponseSchema.parse(await toy.isSupport(ability)) ? toy : null;
  } catch { return null; }
}

const relationSchema = z.object({status: z.literal('ok'), data: z.object({isFollowing: z.boolean()})});
/** Whether the visitor follows this Toy's author. null when unknown (no SDK, not logged in, outside the app…). */
export async function followsToyAuthor(): Promise<boolean | null> {
  const toy = await capable('getAuthorRelation');
  if (!toy) return null;
  try {
    const result = relationSchema.safeParse(await toy.getAuthorRelation());
    return result.success ? result.data.data.isFollowing : null;
  } catch { return null; }
}
const safetySchema = z.object({passed: z.boolean(), status: z.string()});

export type Screening = 'passed' | 'rejected' | 'unavailable';
/**
 * Bilibili's content-safety check on text other people will see. 'unavailable' covers no SDK (outside
 * Bilibili, local dev), not logged in, and the platform reporting it couldn't run — never treat it as passed.
 */
export async function screenText(text: string, scene: string): Promise<Screening> {
  const toy = await capable('checkInputSafety');
  if (!toy) return 'unavailable';
  try {
    const {passed, status} = safetySchema.parse(await toy.checkInputSafety({text, scene}));
    return passed ? 'passed' : status === 'rejected' ? 'rejected' : 'unavailable';
  } catch { return 'unavailable'; }
}

export async function shareInApp(path: string) {
  const toy = window.toy;
  if (!toy) throw Error('Toy SDK unavailable');
  return toy.share({path});
}
/** The SDK rejects base64Data longer than this (characters). */
export const SDK_IMAGE_LIMIT = 5 * 1024 * 1024;
/**
 * Hand an exported image to the Bilibili app: saved to the photo album (skipped when `share`), or, where the album is out of reach
 * (preview pages refuse writes, older apps, permission denied), the app's picture-share panel, which can save it
 * too. null outside the app or when neither works, so the caller falls back to the browser.
 */
export async function saveImageInApp(dataUrl: string, {share = false} = {}): Promise<'album' | 'shared' | null> {
  const base64Data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const album = !share && base64Data.length <= SDK_IMAGE_LIMIT && await capable('saveImageToAlbum');
  if (album) {
    try { await album.saveImageToAlbum({base64Data}); return 'album'; }
    catch (e) { console.warn({event: 'save_image_to_album_failed', error: e}); }
  }
  const picker = await capable('sharePicture');
  if (!picker) return null;
  try { await picker.sharePicture({base64Data}); return 'shared'; }
  catch (e) { console.warn({event: 'share_picture_failed', error: e}); return null; }
}
/**
 * Open a Bilibili page in the app. Synchronous so it runs inside the click; false when there's no SDK, so the
 * caller's own link takes over. If the app refuses, the web page opens instead.
 */
function navigate(type: 'space' | 'video', id: string, url: string) {
  const toy = window.toy;
  if (!toy?.navigate) return false;
  toy.navigate({type, id}).catch(() => window.open(url, '_blank', 'noopener'));
  return true;
}
export const openSpace = (uid: string) => navigate('space', uid, `https://space.bilibili.com/${uid}`);
export const openVideo = (bvid: string) => navigate('video', bvid, `https://www.bilibili.com/video/${bvid}`);

// The SDK has spelled these fields both ways; the host maps avatar/nickname to face/uname.
const profileSchema = z.union([
  z.object({face: z.string().min(1), uname: z.string().min(1)}),
  z.object({avatar: z.string().min(1), nickname: z.string().min(1)}).transform(p => ({face: p.avatar, uname: p.nickname})),
]);
export type Profile = {face: string; uname: string};
let profile: Promise<Profile | null> | null = null;
/**
 * The visitor's own Bilibili avatar and nickname, for signing an exported image. Bilibili asks the visitor
 * for consent the first time. null when declined, unavailable (outside Bilibili, external mobile browser) or
 * malformed; a failure is retried on the next call, a success is kept for the session.
 */
export function myProfile(): Promise<Profile | null> {
  profile ??= (async () => {
    const toy = await capable('getUserProfile');
    if (!toy) return null;
    try {
      const raw = await toy.getUserProfile();
      const parsed = profileSchema.safeParse(raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw);
      return parsed.success ? parsed.data : null;
    } catch (e) { console.warn({event: 'get_user_profile_failed', error: e}); return null; }
  })().then(p => { if (!p) profile = null; return p; });
  return profile;
}
