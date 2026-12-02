import type {ChangeEvent, ComponentProps} from 'react';
import type {LucideIcon} from 'lucide-react';
import type {EditorModal} from '@/features/dialogs/types';
import {useRef} from 'react';
import {DropdownMenu} from 'radix-ui';
import PresetMenu from './PresetMenu';
import {Undo2, Redo2, MoreHorizontal, RotateCcw, FileJson, Upload, Library, Download, Share2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {exportJson, readBoardFile} from '@/lib/files';
import {toast} from '@/lib/toast';
import {dispatch, useEditor} from '@/store/editor';

function MenuItem({icon: Icon, children, ...props}: ComponentProps<typeof DropdownMenu.Item> & {icon: LucideIcon}) {
  return <DropdownMenu.Item className="menu-item" {...props}><Icon size={16}/>{children}</DropdownMenu.Item>;
}

export default function Toolbar({exporting, onOpenModal, onOpenLibrary}: {exporting: boolean; onOpenModal: (modal: EditorModal) => void; onOpenLibrary: () => void}) {
  const {board, past, future} = useEditor();
  const importRef = useRef<HTMLInputElement>(null);
  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const next = await readBoardFile(file);
    if (next) onOpenModal({kind: 'import', board: next});
    else toast('文件格式不对，请选择本工具导出的 JSON');
  }
  return <>
    <div className="toolbar">
      <PresetMenu/>
      <div className="toolbar-actions">
        <button type="button" className="icon-btn" aria-label="撤销" title="撤销 (Ctrl+Z)" disabled={!past.length} onClick={() => dispatch({type: 'undo'})}><Undo2 size={17}/></button>
        <button type="button" className="icon-btn" aria-label="重做" title="重做 (Ctrl+Shift+Z)" disabled={!future.length} onClick={() => dispatch({type: 'redo'})}><Redo2 size={17}/></button>
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild><button type="button" className="icon-btn" aria-label="更多操作" title="更多"><MoreHorizontal size={18}/></button></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu" align="end" sideOffset={6}>
              <MenuItem icon={RotateCcw} onSelect={() => onOpenModal({kind: 'reset'})}>全部移回待定区…</MenuItem>
              <DropdownMenu.Separator className="menu-sep"/>
              <MenuItem icon={FileJson} onSelect={() => { exportJson(board); toast('JSON 已保存'); }}>保存 JSON</MenuItem>
              <MenuItem icon={Upload} onSelect={() => importRef.current?.click()}>导入 JSON…</MenuItem>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <button type="button" className="btn subtle mobile-library" aria-label="打开选手库" onClick={onOpenLibrary}><Library size={16}/><span className="btn-label">选手库</span></button>
        <Button className="btn subtle" aria-label="分享" onClick={() => onOpenModal({kind: 'share'})}><Share2 size={16}/><span className="btn-label">分享</span></Button>
        <Button className="btn primary" aria-label="导出图片" onClick={() => onOpenModal({kind: 'export', share: false})} disabled={exporting}><Download size={16}/>{exporting ? '导出中…' : <>导出<span className="label-wide">图片</span></>}</Button>
      </div>
    </div>
    <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={handleImport}/>
  </>;
}
