import type {ComponentProps} from 'react';
import type {DialogProps} from './types';
import type {CommunityEntry} from '@/lib/builtins';
import {useState} from 'react';
import {Loader2, PlayCircle} from 'lucide-react';
import GithubIcon from '@lobehub/icons/es/Github/components/Mono';
import FollowButton from '@/components/FollowButton';
import Avatar from '@/components/Avatar';
import Modal from '@/components/Modal';
import Logo from '@/components/Logo';
import {builtinCards, community, resolveTemplate} from '@/lib/builtins';
import {REPO_URL} from '@/lib/constants';
import {toast} from '@/lib/toast';
import {openVideo} from '@/lib/toySdk';
import {dispatch, getEditorState} from '@/store/editor';

type CardProps = Pick<CommunityEntry, 'title' | 'description' | 'author' | 'bilibili' | 'video'> & {
  preview: ComponentProps<typeof Logo>['item'][]; count?: number; busy?: boolean; onClick: () => void;
};

function TemplateCard({title, description, count, author, bilibili, video, preview, busy, onClick}: CardProps) {
  return <div className="template-card">
    <button type="button" className="template-main" onClick={onClick} disabled={busy}>
      <span className="template-preview">{preview.slice(0, 5).map((item, i) => <Logo key={i} item={item} size={28}/>)}{busy && <Loader2 size={18} className="spin"/>}</span>
      <strong>{title}</strong>
      {description && <small>{description}</small>}
      {count && <span className="template-count">{count} 个选手</span>}
    </button>
    {author && <div className="template-author">
      {bilibili ? <Avatar uid={bilibili}/> : <span className="avatar-blank"/>}
      <span className="author-name">{author}</span>
      {video && <a className="video-link" href={`https://www.bilibili.com/video/${video}`} target="_blank" rel="noreferrer" title="看 UP 的视频" aria-label={`看 ${author} 的视频`} onClick={e => { if (openVideo(video)) e.preventDefault(); }}><PlayCircle size={16}/></a>}
      {bilibili && <FollowButton uid={bilibili}/>}
    </div>}
  </div>;
}

/** Template center: built-in starters plus community templates from templates/ in the repo. */
export default function TemplateDialog({onClose}: DialogProps) {
  const [loading, setLoading] = useState<string | null>(null);
  /** Community templates (`toastTitle` given) download first, so they show a spinner and confirm with a toast. */
  async function choose(id: string, toastTitle?: string) {
    if (toastTitle) setLoading(id);
    try {
      const template = await resolveTemplate(id);
      dispatch({type: 'loadTemplate', board: template.toBoard(getEditorState().board)});
      if (toastTitle) toast(`已换成「${toastTitle}」，可以撤销`);
      onClose();
    } catch { toast('模板加载失败，请重试'); }
    finally { setLoading(null); }
  }
  return <Modal title="模板中心" onClose={onClose} className="template-modal">
    <p className="modal-description">换模板会替换当前的等级和选手，可以撤销。</p>
    <h3 className="section-title">内置</h3>
    <div className="template-grid">{builtinCards.map(({id, ...t}) => <TemplateCard key={id} {...t} onClick={() => choose(id)}/>)}</div>
    <h3 className="section-title">社区模板 <span className="count">{community.length}</span></h3>
    <div className="template-grid">{community.map(t => <TemplateCard key={t.id} {...t} busy={loading === t.id} onClick={() => choose(t.id, t.title)}/>)}</div>
    <a className="contribute" href={`${REPO_URL}/blob/main/CONTRIBUTING.md`} target="_blank" rel="noreferrer">投稿你的模板：<GithubIcon size={15}/>Nagi-Studio/tier-list</a>
  </Modal>;
}
