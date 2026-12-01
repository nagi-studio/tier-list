import {useRef, useState} from 'react';
import type {CollisionDetection, DndContextProps, Modifier, UniqueIdentifier} from '@dnd-kit/core';
import type {Board as BoardState, Item, Row} from '@/lib/board';
import {createDragParser, rowDragId} from './drag';
import type {DragNode, DragSource} from './drag';
import {POOL, TRASH} from '@/lib/ids';
import type {ItemId, ContainerId} from '@/lib/ids';
import {DndContext, DragOverlay, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, pointerWithin, rectIntersection, closestCenter} from '@dnd-kit/core';
import {SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {Plus} from 'lucide-react';
import TierRow from './TierRow';
import Pool from './Pool';
import Trash from './Trash';
import {TileFace} from './Tile';
import CreditBar from './CreditBar';
import TitleInput from './TitleInput';
import {useScreening} from '@/lib/screening';
import {allItems, boardText, MAX_ROWS} from '@/lib/board';
import {deleteRow, endItemDrag} from '@/lib/actions';
import {dispatch, getEditorState} from '@/store/editor';

// The boundary parses each registered droppable once per collision pass. The collision policy
// then works on discriminated nodes, including the distinction between a row and its item container.
// A tile that just moved to another tier changes the layout under the pointer; re-detecting before that
// settles can pick a tile in the old tier, move it back, and repeat within one frame until React aborts
// ("Maximum update depth exceeded" → blank page). While `settling.current` is set we keep the last target.
type Settle = {settling: boolean; lastOver: UniqueIdentifier | null};
function collisionFor(parse: ReturnType<typeof createDragParser>, settle: Settle): CollisionDetection {
  const detect = collisionPolicy(parse, () => settle.lastOver === TRASH);
  return args => {
    if (settle.settling && settle.lastOver != null) return [{id: settle.lastOver}];
    const hits = detect(args);
    settle.lastOver = hits[0]?.id ?? null;
    return hits;
  };
}

// The trash catches a drop near it, not only on it: within TRASH_REACH px of the pill (half again upward, where
// the hand comes from). Once caught it holds until the pointer is TRASH_HOLD px away, so it doesn't flicker.
const TRASH_REACH = 40, TRASH_HOLD = 72;
function nearTrash(args: Parameters<CollisionDetection>[0], ids: UniqueIdentifier[], holding: boolean) {
  const m = holding ? TRASH_HOLD : TRASH_REACH, p = args.pointerCoordinates, c = args.collisionRect;
  return ids.filter(id => {
    const r = args.droppableRects.get(id);
    if (!r) return false;
    if (!p) return c.top < r.bottom && c.bottom > r.top && c.left < r.right && c.right > r.left; // keyboard drags
    return p.x >= r.left - m && p.x <= r.right + m && p.y >= r.top - m * 1.5 && p.y <= r.bottom + m;
  }).map(id => ({id}));
}

/** Near the trash, the dragged tile jumps onto it (and shrinks, in CSS), so it reads as caught. */
const snapToTrash: Modifier = ({transform, over, active}) => {
  const start = active?.rect.current.initial;
  if (over?.id !== TRASH || !start) return transform;
  return {...transform, x: over.rect.left + over.rect.width / 2 - start.left - start.width / 2, y: over.rect.top + over.rect.height / 2 - start.top - start.height / 2};
};

function collisionPolicy(parse: ReturnType<typeof createDragParser>, holdingTrash: () => boolean): CollisionDetection {
  return args => {
    const nodes = args.droppableContainers.map(container => ({container, node: parse(container.id)}));
    const trash = nearTrash(args, nodes.filter(({node}) => node?.kind === 'trash').map(({container}) => container.id), holdingTrash());
    if (trash.length) return trash;
    const rest = nodes.filter(({node}) => node && node.kind !== 'trash');
    if (parse(args.active.id)?.kind === 'row') return closestCenter({...args, droppableContainers: rest.filter(({node}) => node?.kind === 'row').map(({container}) => container)});
    args = {...args, droppableContainers: rest.filter(({node}) => node?.kind !== 'row').map(({container}) => container)};
    const hits = pointerWithin(args);
    if (hits.length) {
      const itemHits = hits.filter(hit => parse(hit.id)?.kind === 'item');
      return itemHits.length ? itemHits : hits;
    }
    const intersect = rectIntersection(args);
    return intersect.length ? intersect : closestCenter(args);
  };
}

/** The exportable tier list plus the pool, sharing one drag context. `ref` points at the export canvas. */
export default function Board({board, dragId, touch, onEditItem, onEditRow, onNewItem}: {board: BoardState; dragId?: ItemId; touch: boolean; onEditItem: (item: Item) => void; onEditRow: (row: Row) => void; onNewItem: (target: ContainerId) => void}) {
  const [source, setSource] = useState<DragSource | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  // "模板来自 @作者" only beside content that passed the check and holds no uploaded pictures (the check can't
  // see images), and not while the title is mid-edit — the same rule exports follow, since screenshots exist.
  const [editingTitle, setEditingTitle] = useState(false);
  const verdict = useScreening(boardText(board));
  const showCredit = verdict === 'passed' && !editingTitle && !allItems(board).some(item => item.image);
  const parse = createDragParser(board);
  const settle = useRef<Settle>({settling: false, lastOver: null}).current;
  const collision = collisionFor(parse, settle);
  const nameOf = (id: UniqueIdentifier) => {
    const node = parse(id);
    if (node?.kind === 'row') return `等级 ${board.rows.find(row => row.id === node.id)?.label ?? ''}`;
    return node?.kind === 'item' ? allItems(board).find(item => item.id === node.id)?.name ?? '卡片' : '卡片';
  };
  const accessibility: DndContextProps['accessibility'] = {
    announcements: {
      onDragStart: ({active}) => `已拿起 ${nameOf(active.id)}`,
      onDragOver: ({over}) => over ? '已移到目标区域' : '请移动到一个等级或待定区',
      onDragMove: () => undefined, onDragEnd: () => '卡片已放置', onDragCancel: () => '已取消拖动',
    },
    screenReaderInstructions: {draggable: '按空格拿起卡片，使用方向键移动，再按空格放下，按 Escape 取消。'},
  };
  // Sortable rows are drop targets only for row drags; item drags use their containers.
  const itemTarget = (node: DragNode | null) => node?.kind === 'row' ? null : node;
  const sensors = useSensors(
    useSensor(MouseSensor, {activationConstraint: {distance: 5}}),
    useSensor(TouchSensor, {activationConstraint: {delay: 180, tolerance: 7}}),
    useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
  );
  const endDrag = () => { setSource(null); setOverTrash(false); delete document.documentElement.dataset.dragging; };
  const ranked = board.rows.reduce((n, r) => n + r.items.length, 0);
  const dragging = dragId && allItems(board).find(i => i.id === dragId);
  return <DndContext sensors={sensors} collisionDetection={collision} accessibility={accessibility}
    onDragStart={({active}) => {
      document.documentElement.dataset.dragging = ''; // hides toasts, which sit where the trash appears
      const node = parse(active.id);
      if (node?.kind === 'item' || node?.kind === 'row') {
        setSource(node);
        if (node.kind === 'item') dispatch({type: 'dragStart', id: node.id});
      }
    }}
    onDragOver={({over}) => {
      setOverTrash(over?.id === TRASH);
      if (source?.kind !== 'item') return;
      const before = getEditorState().board;
      dispatch({type: 'dragOver', target: itemTarget(over ? parse(over.id) : null)});
      if (getEditorState().board !== before) {
        settle.settling = true;
        requestAnimationFrame(() => { settle.settling = false; });
      }
    }}
    onDragEnd={({over}) => {
      const target = over ? parse(over.id) : null;
      if (source?.kind === 'item') endItemDrag({target: itemTarget(target)});
      else if (source?.kind === 'row') {
        if (target?.kind === 'trash') deleteRow(source.id);
        else if (target?.kind === 'row') dispatch({type: 'moveRowTo', id: source.id, overId: target.id});
      }
      endDrag();
    }}
    onDragCancel={() => { dispatch({type: 'dragCancel'}); endDrag(); }}>
    <div className="export-canvas">
      <div className="board-heading">
        <TitleInput key={board.title} title={board.title} onEditingChange={setEditingTitle}/>
        <span className="board-meta">{ranked} / {ranked + board.pool.length} 已排</span>
      </div>
      {showCredit && board.credit && <CreditBar credit={board.credit}/>}
      <div className="tier-board">
        <SortableContext items={board.rows.map(r => rowDragId(r.id))} strategy={verticalListSortingStrategy}>
          {board.rows.map((row, index) => <TierRow key={row.id} row={row} index={index} total={board.rows.length} onEditItem={onEditItem} onEditRow={() => onEditRow(row)} onAddItem={() => onNewItem(row.id)}/>)}
        </SortableContext>
      </div>
    </div>
    <button type="button" className="add-row" onClick={() => dispatch({type: 'addRow'})} disabled={board.rows.length >= MAX_ROWS}><Plus size={15}/>添加等级</button>
    <Trash dragKind={source?.kind}/>
    <Pool items={board.pool} rankedCount={ranked} touch={touch} onEditItem={onEditItem} onAddItem={() => onNewItem(POOL)}/>
    <DragOverlay modifiers={[snapToTrash]} className={overTrash ? 'overlay-in-trash' : undefined} dropAnimation={overTrash ? null : undefined}>{dragging ? <TileFace item={dragging}/> : null}</DragOverlay>
  </DndContext>;
}
