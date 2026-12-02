// Higher-level user actions that combine a dispatch with feedback.
import {allItems} from './board.ts';
import type {Item} from './board.ts';
import type {ItemId, RowId} from './ids';
import {highlightItems} from './highlight.ts';
import {toast} from './toast.ts';
import {dispatch, getEditorState} from '../store/editor.ts';

const undo = {label: '撤销', onClick: () => dispatch({type: 'undo'})};

export function deleteItem(id: ItemId) {
  const exists = allItems(getEditorState().board).some(i => i.id === id);
  if (exists) dispatch({type: 'removeItem', id}); // no toast: it would cover the trash and slow the next delete; undo is in the toolbar
}

export function deleteRow(id: RowId) {
  const {rows} = getEditorState().board, row = rows.find(r => r.id === id);
  if (!row) return;
  if (rows.length === 1) { toast('至少要保留一个等级'); return; }
  dispatch({type: 'deleteRow', id});
  toast(`已删除等级「${row.label}」${row.items.length ? '，选手回到了待定区' : ''}`, {action: undo});
}

/** Add library items to the pool and flash them; `scroll` brings the first into view (phones, where the library covered it). */
export function addToPool(items: Item[], message: string, {scroll}: {scroll: boolean}) {
  dispatch({type: 'addItems', items});
  toast(message);
  highlightItems(items.map(item => item.id), {scroll});
}
