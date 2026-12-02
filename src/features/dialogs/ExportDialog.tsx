import type {LucideIcon} from 'lucide-react';
import type {DialogProps} from './types';
import type {Board} from '@/lib/board';
import {useEffect, useState} from 'react';
import {Download, QrCode, Share2, UserRound} from 'lucide-react';
import {Button} from '@/components/ui/button';
import Modal from '@/components/Modal';
import {sdkReady, supports} from '@/lib/toySdk';
import {dispatch} from '@/store/editor';

function Option({icon: Icon, label, hint, checked, onChange}: {icon: LucideIcon; label: string; hint: string; checked: boolean; onChange: () => void}) {
  return <label className="export-option">
    <Icon size={18}/>
    <span><strong>{label}</strong><small>{hint}</small></span>
    <input type="checkbox" className="switch" checked={checked} onChange={onChange}/>
  </label>;
}

/** What goes on the exported image, then save it or (`share`) hand it to a share panel. */
export default function ExportDialog({board, share, onExport, onClose}: DialogProps & {board: Board; share: boolean; onExport: () => void}) {
  // Signing needs the visitor's Bilibili profile, which only the Toy SDK can give.
  const [canSign, setCanSign] = useState(false);
  useEffect(() => {
    let live = true;
    void sdkReady().then(() => supports('getUserProfile')).then(ok => { if (live) setCanSign(ok); });
    return () => { live = false; };
  }, []);
  return <Modal title={share ? '分享图片' : '导出图片'} onClose={onClose}>
    <div className="export-options">
      <Option icon={QrCode} label="带二维码" hint={board.credit ? '扫码打开同款模板' : '扫码打开万物皆可排'}
        checked={board.exportQr !== false} onChange={() => dispatch({type: 'toggleExportQr'})}/>
      {canSign && <Option icon={UserRound} label="署上我的名字" hint="印上你的 B 站头像和昵称，第一次会请你授权"
        checked={board.exportSelf === true} onChange={() => dispatch({type: 'toggleExportSelf'})}/>}
    </div>
    <Button className="btn primary wide" onClick={onExport}>{share ? <Share2 size={16}/> : <Download size={16}/>}{share ? '分享图片' : '保存图片'}</Button>
  </Modal>;
}
