import type {ContainerId} from '@/lib/ids';
import type {Board, Item, Row} from '@/lib/board';

export type EditorModal =
  | {kind: 'item'; item: Item; target: ContainerId; isNew: boolean}
  | {kind: 'row'; row: Row}
  | {kind: 'template'}
  | {kind: 'share'}
  | {kind: 'export'; share: boolean}
  | {kind: 'reset'}
  | {kind: 'import'; board: Board}
  | {kind: 'image'; dataUrl: string};
export type DialogProps = {onClose: () => void};
