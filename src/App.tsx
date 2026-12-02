import {flushSync} from 'react-dom';
import type {ChangeEvent} from 'react';
import type {Model} from '@/lib/catalog';
import type {Item} from '@/lib/board';
import type {EditorModal} from '@/features/dialogs/types';
import {useRef, useState} from 'react';
import {Drawer, DrawerContent, DrawerTitle} from '@/components/ui/drawer';
import {Toaster} from '@/components/ui/sonner';
import Header from '@/features/layout/Header';
import Toolbar from '@/features/board/Toolbar';
import Board from '@/features/board/Board';
import LibraryPanel from '@/features/library/LibraryPanel';
import TemplateLibrary from '@/features/library/TemplateLibrary';
import EmptyLibrary from '@/features/library/EmptyLibrary';
import {community} from '@/lib/community';
import {AI_TEMPLATE_ID} from '@/lib/constants';
import type {TemplateItem} from '@/lib/template';
import ItemDialog from '@/features/dialogs/ItemDialog';
import RowDialog from '@/features/dialogs/RowDialog';
import TemplateDialog from '@/features/dialogs/TemplateDialog';
import ConfirmDialog from '@/features/dialogs/ConfirmDialog';
import ShareDialog from '@/features/dialogs/ShareDialog';
import ImageDialog from '@/features/dialogs/ImageDialog';
import ExportDialog from '@/features/dialogs/ExportDialog';
import ShareCard from '@/features/export/ShareCard';
import type {Sharer} from '@/features/export/ShareCard';
import {useMediaQuery} from '@/hooks/useMediaQuery';
import {allItems, boardText, containerOf, fromCatalog, presetOf} from '@/lib/board';
import {exportImage, exportJson, inlineImage, readBoardFile} from '@/lib/files';
import {newItemId, POOL} from '@/lib/ids';
import type {ContainerId} from '@/lib/ids';
import {toast} from '@/lib/toast';
import {myProfile, supports} from '@/lib/toySdk';
import {screen} from '@/lib/screening';
import {highlightItems} from '@/lib/highlight';
import {clearIncomingShare, useIncomingShare} from '@/lib/share';
import {dispatch, useEditor} from '@/store/editor';

// Bilibili's image CDN resizes on request; a 22 px avatar at 2x needs no more than 96 px.
const faceUrl = (face: string) => /^https?:\/\/[^/]*hdslb\.com\/bfs\//.test(face) ? `${face.replace(/^http:/, 'https:')}@96w_96h.webp` : face;

export default function App() {
  const {board, past, future, drag, saveError} = useEditor();
  const [modal, setModal] = useState<EditorModal | null>(null), [libraryOpen, setLibraryOpen] = useState(false), [exporting, setExporting] = useState<{signed: boolean; sharer: Sharer | null} | null>(null);
  const isMobile = useMediaQuery('(max-width: 900px)');
  const incoming = useIncomingShare();
  const shareRef = useRef<HTMLDivElement>(null), importRef = useRef<HTMLInputElement>(null);
  const closeModal = () => setModal(null);

  const added = new Set(allItems(board).map(i => i.catalogId));
  const editItem = (item: Item) => setModal({kind: 'item', item: {...item}, target: containerOf(board, item.id) ?? POOL, isNew: false});
  const newItem = (target: ContainerId = POOL, name = '') => setModal({kind: 'item', item: {id: newItemId(), name}, target, isNew: true});
  function addModels(models: Model[]) {
    const items = models.map(fromCatalog);
    dispatch({type: 'addItems', items});
    toast(models.length === 1 ? `已加入待定区：${models[0]?.name}` : `已加入 ${models.length} 个旗舰模型`);
    // On phones the library covers the board: close it and bring the new tile into view.
    if (isMobile) setLibraryOpen(false);
    highlightItems(items.map(item => item.id), {scroll: isMobile});
  }
  /**
   * The template author's name and the QR code only go on images whose text passed Bilibili's content check
   * and that hold no uploaded pictures (the check can't see images), so nobody can attach an author's name
   * to content they never approved. Rejected text isn't exported at all. The exporter's own name goes on only
   * when they turned it on in the export dialog and Bilibili gave us their profile.
   */
  async function handleExport({share}: {share: boolean}) {
    const verdict = await screen(boardText(board));
    if (verdict === 'rejected') { toast('标题、等级或选手名里有不能公开的内容，改一下再导出'); return; }
    const uploads = allItems(board).some(item => item.image);
    const signed = verdict === 'passed' && !uploads;
    // The switch only shows where the SDK can sign (ExportDialog); elsewhere a saved "on" is ignored quietly.
    const signSelf = board.exportSelf === true && await supports('getUserProfile');
    const profile = signSelf ? await myProfile() : null;
    const sharer = profile && {uname: profile.uname, face: await inlineImage(faceUrl(profile.face))};
    // Mount the off-screen share card synchronously, snapshot it, then unmount.
    flushSync(() => setExporting({signed, sharer}));
    try {
      if (!shareRef.current) return;
      const result = await exportImage(shareRef.current, board.title, {share});
      const notes = [
        signed || !board.credit ? '' : uploads ? '含自己上传的图片，所以不带模板署名' : '没能检查内容，所以不带模板署名和二维码',
        signSelf && !profile ? '没拿到你的 B 站头像和昵称，这次没署名' : '',
      ].filter(Boolean).join('，');
      if (result.via === 'preview') setModal({kind: 'image', dataUrl: result.dataUrl});
      // Share panels and the preview speak for themselves; only say "saved" when it was.
      const done = result.via === 'album' ? '已保存到相册' : result.via === 'downloaded' ? '图片已导出' : '';
      if (result.via !== 'cancelled' && (done || notes)) toast([done, notes].filter(Boolean).join('。'));
    }
    catch (e) { console.error({event: 'export_png_failed', title: board.title, error: e}); toast('导出失败，请重试或先保存 JSON'); }
    finally { setExporting(null); }
  }
  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const next = await readBoardFile(file);
    if (next) setModal({kind: 'import', board: next});
    else toast('文件格式不对，请选择本工具导出的 JSON');
  }

  // The library follows the board's template: AI catalog, the community template's own contestants, or nothing.
  const closeLibrary = isMobile ? () => setLibraryOpen(false) : null;
  const communityEntry = board.credit && community.find(t => t.id === board.credit?.template);
  const onBoard = new Set(allItems(board).map(i => i.name));
  function addTemplateItems(items: TemplateItem[]) {
    const created = items.map(({tier: _tier, ...item}) => ({...item, id: newItemId()}));
    dispatch({type: 'addItems', items: created});
    toast(items.length === 1 ? `已加入待定区：${items[0]?.name}` : `已加回 ${items.length} 个选手`);
    if (isMobile) setLibraryOpen(false);
    highlightItems(created.map(item => item.id), {scroll: isMobile});
  }
  const library = communityEntry
    ? <TemplateLibrary entry={communityEntry} onBoard={onBoard} onAdd={addTemplateItems} onCreate={name => newItem(POOL, name)} onClose={closeLibrary}/>
    : board.credit?.template === AI_TEMPLATE_ID || allItems(board).some(i => i.catalogId)
      ? <LibraryPanel added={added} onAdd={m => addModels([m])} onAddMany={addModels} onCreate={name => newItem(POOL, name)} onClose={closeLibrary}/>
      : <EmptyLibrary onCreate={() => { setLibraryOpen(false); newItem(); }} onOpenTemplates={() => { setLibraryOpen(false); setModal({kind: 'template'}); }} onClose={closeLibrary}/>;
  const rowIndex = modal?.kind === 'row' ? board.rows.findIndex(r => r.id === modal.row.id) : -1;

  return <div className="app-shell">
    <Header theme={board.theme} saveError={saveError} onOpenTemplates={() => setModal({kind: 'template'})}/>
    <main className="workspace">
      <section className="editor">
        <Toolbar preset={presetOf(board)} canUndo={past.length > 0} canRedo={future.length > 0} exporting={exporting != null}
          onExport={() => setModal({kind: 'export', share: false})} onSaveJson={() => { exportJson(board); toast('JSON 已保存'); }} onImportJson={() => importRef.current?.click()}
          onOpenLibrary={() => setLibraryOpen(true)} onOpenModal={setModal}/>
        <Board board={board} dragId={drag?.id} touch={isMobile} onEditItem={editItem} onEditRow={row => setModal({kind: 'row', row: {...row}})} onNewItem={newItem}/>
      </section>
      {isMobile
        ? <Drawer open={libraryOpen} onOpenChange={setLibraryOpen}><DrawerContent className="library sheet" aria-describedby={undefined}><DrawerTitle className="sr-only">选手库</DrawerTitle>{library}</DrawerContent></Drawer>
        : <aside className="library">{library}</aside>}
    </main>
    <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={handleImport}/>

    {modal?.kind === 'item' && <ItemDialog {...modal} rows={board.rows} onClose={closeModal}/>}
    {modal?.kind === 'row' && rowIndex >= 0 && <RowDialog row={modal.row} index={rowIndex} total={board.rows.length} onClose={closeModal}/>}
    {modal?.kind === 'template' && <TemplateDialog onClose={closeModal}/>}
    {modal?.kind === 'share' && <ShareDialog onClose={closeModal} onShareImage={() => setModal({kind: 'export', share: true})}/>}
    {modal?.kind === 'export' && <ExportDialog board={board} share={modal.share} onClose={closeModal} onExport={() => { closeModal(); void handleExport({share: modal.share}); }}/>}
    {modal?.kind === 'image' && <ImageDialog dataUrl={modal.dataUrl} onClose={closeModal}/>}
    {incoming?.status === 'ready' && <ConfirmDialog title={incoming.kind === 'template' ? '用这个模板？' : '打开别人分享的榜单？'} description={`「${incoming.title}」· ${incoming.count} 个选手${incoming.credit?.author ? `，模板来自 @${incoming.credit.author}` : ''}。会替换你当前的画布，可以撤销。`} confirmLabel="打开" onConfirm={() => { dispatch({type: 'loadTemplate', board: incoming.board(board)}); toast(incoming.kind === 'template' ? `已换成「${incoming.title}」` : '已打开分享的榜单'); }} onClose={clearIncomingShare}/>}
    {incoming?.status === 'error' && <ConfirmDialog title="链接打不开" description={incoming.error} confirmLabel="知道了" onConfirm={() => {}} onClose={clearIncomingShare}/>}
    {modal?.kind === 'reset' && <ConfirmDialog title="全部移回待定区？" description="所有选手回到待定区，标题和等级保留。可以撤销。" confirmLabel="移回待定区" onConfirm={() => dispatch({type: 'resetPlacements'})} onClose={closeModal}/>}
    {modal?.kind === 'import' && <ConfirmDialog title="导入这份榜单？" description={`「${modal.board.title}」· ${allItems(modal.board).length} 个选手。会替换当前画布，可以撤销。`} confirmLabel="导入榜单" onConfirm={() => { dispatch({type: 'importBoard', board: modal.board}); toast('榜单已导入'); }} onClose={closeModal}/>}
    {exporting && <div className="share-stage" aria-hidden="true"><ShareCard ref={shareRef} board={board} signed={exporting.signed} showQr={exporting.signed && board.exportQr !== false} sharer={exporting.sharer}/></div>}
    <Toaster theme={board.theme} position="bottom-center" offset={24}/>
  </div>;
}
