import type {Item} from '@/lib/board';
import type {EditorModal} from '@/features/dialogs/types';
import {useState} from 'react';
import {Drawer, DrawerContent, DrawerTitle} from '@/components/ui/drawer';
import {Toaster} from '@/components/ui/sonner';
import Header from '@/features/layout/Header';
import Toolbar from '@/features/board/Toolbar';
import Board from '@/features/board/Board';
import Library from '@/features/library/Library';
import ItemDialog from '@/features/dialogs/ItemDialog';
import RowDialog from '@/features/dialogs/RowDialog';
import TemplateDialog from '@/features/dialogs/TemplateDialog';
import ConfirmDialog from '@/features/dialogs/ConfirmDialog';
import ShareDialog from '@/features/dialogs/ShareDialog';
import ImageDialog from '@/features/dialogs/ImageDialog';
import ExportDialog from '@/features/dialogs/ExportDialog';
import {useBoardExport} from '@/features/export/useBoardExport';
import {useMediaQuery} from '@/hooks/useMediaQuery';
import {allItems, containerOf} from '@/lib/board';
import {newItemId, POOL} from '@/lib/ids';
import type {ContainerId} from '@/lib/ids';
import {toast} from '@/lib/toast';
import {clearIncomingShare, useIncomingShare} from '@/lib/share';
import {dispatch, useEditor} from '@/store/editor';

export default function App() {
  const {board, drag, saveError} = useEditor();
  const [modal, setModal] = useState<EditorModal | null>(null), [libraryOpen, setLibraryOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 900px)');
  const incoming = useIncomingShare();
  const exporter = useBoardExport({board, onPreview: dataUrl => setModal({kind: 'image', dataUrl})});
  const closeModal = () => setModal(null);

  const editItem = (item: Item) => setModal({kind: 'item', item: {...item}, target: containerOf(board, item.id) ?? POOL, isNew: false});
  const newItem = (target: ContainerId = POOL, name = '') => setModal({kind: 'item', item: {id: newItemId(), name}, target, isNew: true});
  const library = <Library onCreate={name => newItem(POOL, name)} onOpenTemplates={() => setModal({kind: 'template'})} onClose={isMobile ? () => setLibraryOpen(false) : null}/>;
  const rowIndex = modal?.kind === 'row' ? board.rows.findIndex(r => r.id === modal.row.id) : -1;

  return <div className="app-shell">
    <Header theme={board.theme} saveError={saveError} onOpenTemplates={() => setModal({kind: 'template'})}/>
    <main className="workspace">
      <section className="editor">
        <Toolbar exporting={exporter.busy} onOpenModal={setModal} onOpenLibrary={() => setLibraryOpen(true)}/>
        <Board board={board} dragId={drag?.id} touch={isMobile} onEditItem={editItem} onEditRow={row => setModal({kind: 'row', row: {...row}})} onNewItem={newItem}/>
      </section>
      {isMobile
        ? <Drawer open={libraryOpen} onOpenChange={setLibraryOpen}><DrawerContent className="library sheet" aria-describedby={undefined}><DrawerTitle className="sr-only">选手库</DrawerTitle>{library}</DrawerContent></Drawer>
        : <aside className="library">{library}</aside>}
    </main>

    {modal?.kind === 'item' && <ItemDialog {...modal} rows={board.rows} onClose={closeModal}/>}
    {modal?.kind === 'row' && rowIndex >= 0 && <RowDialog row={modal.row} index={rowIndex} total={board.rows.length} onClose={closeModal}/>}
    {modal?.kind === 'template' && <TemplateDialog onClose={closeModal}/>}
    {modal?.kind === 'share' && <ShareDialog onClose={closeModal} onShareImage={() => setModal({kind: 'export', share: true})}/>}
    {modal?.kind === 'export' && <ExportDialog board={board} share={modal.share} onClose={closeModal} onExport={() => { closeModal(); void exporter.run(modal.share); }}/>}
    {modal?.kind === 'image' && <ImageDialog dataUrl={modal.dataUrl} onClose={closeModal}/>}
    {incoming?.status === 'ready' && <ConfirmDialog title={incoming.kind === 'template' ? '用这个模板？' : '打开别人分享的榜单？'} description={`「${incoming.title}」· ${incoming.count} 个选手${incoming.credit?.author ? `，模板来自 @${incoming.credit.author}` : ''}。会替换你当前的画布，可以撤销。`} confirmLabel="打开" onConfirm={() => { dispatch({type: 'loadTemplate', board: incoming.board(board)}); toast(incoming.kind === 'template' ? `已换成「${incoming.title}」` : '已打开分享的榜单'); }} onClose={clearIncomingShare}/>}
    {incoming?.status === 'error' && <ConfirmDialog title="链接打不开" description={incoming.error} confirmLabel="知道了" onConfirm={() => {}} onClose={clearIncomingShare}/>}
    {modal?.kind === 'reset' && <ConfirmDialog title="全部移回待定区？" description="所有选手回到待定区，标题和等级保留。可以撤销。" confirmLabel="移回待定区" onConfirm={() => dispatch({type: 'resetPlacements'})} onClose={closeModal}/>}
    {modal?.kind === 'import' && <ConfirmDialog title="导入这份榜单？" description={`「${modal.board.title}」· ${allItems(modal.board).length} 个选手。会替换当前画布，可以撤销。`} confirmLabel="导入榜单" onConfirm={() => { dispatch({type: 'importBoard', board: modal.board}); toast('榜单已导入'); }} onClose={closeModal}/>}
    {exporter.stage}
    <Toaster theme={board.theme} position="bottom-center" offset={24}/>
  </div>;
}
