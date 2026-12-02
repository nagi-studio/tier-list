import type {MouseEvent} from 'react';
import type {DialogProps} from './types';
import {useState} from 'react';
import {Link2, ImageIcon, Share2, Check, Loader2} from 'lucide-react';
import {Tabs} from 'radix-ui';
import {Button} from '@/components/ui/button';
import Modal from '@/components/Modal';
import {createShareLink, shareText} from '@/lib/share';
import {checkShare} from '@/lib/screening';
import {supports, shareInApp} from '@/lib/toySdk';
import {copyText} from '@/lib/utils';
import {toast} from '@/lib/toast';
import {getEditorState} from '@/store/editor';

type ShareState =
  | {status: 'idle'}
  | {status: 'working'}
  | {status: 'error'; message: string}
  | {status: 'ready'; link: Awaited<ReturnType<typeof createShareLink>>; canShare: boolean};

/** Share the board as a link (with the current ranking, or as a blank template for others to fill in), or as an image. */
export default function ShareDialog({onClose, onShareImage}: DialogProps & {onShareImage: () => void}) {
  const [mode, setMode] = useState('ranking');
  const [state, setState] = useState<ShareState>({status: 'idle'}); // idle | working | ready | error
  const [copied, setCopied] = useState(false);
  const ranked = getEditorState().board.rows.some(r => r.items.length);

  async function prepare(nextMode = mode) {
    setState({status: 'working'}); setCopied(false);
    try {
      const link = await createShareLink(getEditorState().board, {withPlacement: nextMode === 'ranking'});
      const check = await checkShare(shareText(link.template));
      if (!check.ok) { setState({status: 'error', message: check.message}); return; }
      setState({status: 'ready', link, canShare: await supports('share')});
    } catch (e) { console.error({event: 'create_share_link_failed', error: e}); setState({status: 'error', message: '生成链接失败，请重试'}); }
  }
  async function copy(e: MouseEvent<HTMLButtonElement>) {
    if (state.status !== 'ready') return;
    if (await copyText(state.link.url, e.currentTarget.closest<HTMLElement>('[role=dialog]') ?? undefined)) { setCopied(true); toast('链接已复制'); return; }
    document.querySelector<HTMLInputElement>('.share-url')?.select();
    toast('没能自动复制，链接已选中，长按或 Ctrl+C 复制');
  }
  return <Modal title="分享" onClose={onClose}>
    <Tabs.Root value={mode} onValueChange={m => { setMode(m); if (state.status !== 'idle') prepare(m); }}>
      <Tabs.List className="segmented full" aria-label="分享内容">
        <Tabs.Trigger value="ranking">我的排位</Tabs.Trigger>
        <Tabs.Trigger value="template">空白模板</Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>
    <p className="modal-description share-hint">{mode === 'ranking'
      ? (ranked ? '对方打开就能看到你排好的结果，也可以接着改。' : '你还没排任何选手，对方看到的会是空榜。')
      : '只分享等级和选手，对方从头开始排。适合发动态让大家各排各的。'}</p>
    {state.status === 'idle' && <Button className="btn primary wide" onClick={() => prepare()}><Link2 size={16}/>生成分享链接</Button>}
    {state.status === 'working' && <div className="share-status"><Loader2 size={18} className="spin"/>正在生成…</div>}
    {state.status === 'error' && <div className="share-status error-text">{state.message}<button type="button" className="link-btn" onClick={() => prepare()}>重试</button></div>}
    {state.status === 'ready' && <div className="share-ready">
      <input className="share-url" readOnly value={state.link.url} aria-label="分享链接" onFocus={e => e.target.select()}/>
      <div className="share-actions">
        <Button className="btn primary" onClick={copy}>{copied ? <Check size={16}/> : <Link2 size={16}/>}{copied ? '已复制' : '复制链接'}</Button>
        {state.canShare && <Button className="btn subtle" onClick={() => shareInApp(state.link.path).catch(() => toast('没能打开分享面板'))}><Share2 size={16}/>分享到 B 站</Button>}
      </div>
      {state.link.droppedImages > 0 && <p className="field-hint">有 {state.link.droppedImages} 个选手用的是你上传的图片，链接里放不下，对方会看到首字或 Emoji。</p>}
    </div>}
    {mode === 'ranking' && <Button className="btn subtle wide share-image" onClick={onShareImage}><ImageIcon size={16}/>分享图片（带二维码）</Button>}
  </Modal>;
}
