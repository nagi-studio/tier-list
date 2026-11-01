import type {DialogProps} from './types';
import Modal from '@/components/Modal';

/** Last resort on phones where neither the app nor the system share sheet could save the image. */
export default function ImageDialog({dataUrl, onClose}: DialogProps & {dataUrl: string}) {
  return <Modal title="长按图片保存" onClose={onClose}>
    <img className="export-preview" src={dataUrl} alt="导出的排行榜图片"/>
  </Modal>;
}
