import {flushSync} from 'react-dom';
import {useRef, useState} from 'react';
import type {Board} from '@/lib/board';
import ShareCard from './ShareCard';
import type {Sharer} from './ShareCard';
import {creditState} from '@/lib/credit';
import {exportImage, inlineImage} from '@/lib/files';
import {toast} from '@/lib/toast';
import {myProfile, supports} from '@/lib/toySdk';

// Bilibili's image CDN resizes on request; a 22 px avatar at 2x needs no more than 96 px.
const faceUrl = (face: string) => /^https?:\/\/[^/]*hdslb\.com\/bfs\//.test(face) ? `${face.replace(/^http:/, 'https:')}@96w_96h.webp` : face;

/**
 * Export the board as an image. The template credit follows lib/credit; rejected text isn't exported at all.
 * The exporter's own name goes on only when they turned it on in the export dialog and Bilibili gave us their
 * profile. Render `stage` somewhere in the tree: it holds the off-screen card while an export runs.
 */
export function useBoardExport({board, onPreview}: {board: Board; onPreview: (dataUrl: string) => void}) {
  const [card, setCard] = useState<{signed: boolean; sharer: Sharer | null} | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  async function run(share: boolean) {
    const credit = await creditState(board);
    if (credit === 'rejected') { toast('标题、等级或选手名里有不能公开的内容，改一下再导出'); return; }
    const signed = credit === 'shown';
    // The switch only shows where the SDK can sign (ExportDialog); elsewhere a saved "on" is ignored quietly.
    const signSelf = board.exportSelf === true && await supports('getUserProfile');
    const profile = signSelf ? await myProfile() : null;
    const sharer = profile && {uname: profile.uname, face: await inlineImage(faceUrl(profile.face))};
    // Mount the off-screen share card synchronously, snapshot it, then unmount.
    flushSync(() => setCard({signed, sharer}));
    try {
      if (!ref.current) return;
      const result = await exportImage(ref.current, board.title, {share});
      const notes = [
        signed || !board.credit ? '' : credit === 'uploads' ? '含自己上传的图片，所以不带模板署名' : '没能检查内容，所以不带模板署名和二维码',
        signSelf && !profile ? '没拿到你的 B 站头像和昵称，这次没署名' : '',
      ].filter(Boolean).join('，');
      if (result.via === 'preview') onPreview(result.dataUrl);
      // Share panels and the preview speak for themselves; only say "saved" when it was.
      const done = result.via === 'album' ? '已保存到相册' : result.via === 'downloaded' ? '图片已导出' : '';
      if (result.via !== 'cancelled' && (done || notes)) toast([done, notes].filter(Boolean).join('。'));
    }
    catch (e) { console.error({event: 'export_png_failed', title: board.title, error: e}); toast('导出失败，请重试或先保存 JSON'); }
    finally { setCard(null); }
  }

  const stage = card && <div className="share-stage" aria-hidden="true"><ShareCard ref={ref} board={board} signed={card.signed} sharer={card.sharer}/></div>;
  return {busy: card != null, run, stage};
}
