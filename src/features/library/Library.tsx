import LibraryPanel from './LibraryPanel';
import TemplateLibrary from './TemplateLibrary';
import EmptyLibrary from './EmptyLibrary';
import {allItems} from '@/lib/board';
import {community} from '@/lib/community';
import {AI_TEMPLATE_ID} from '@/lib/constants';
import {useEditor} from '@/store/editor';

/**
 * The library follows the board's template: AI catalog, the community template's own contestants, or nothing.
 * `onClose` is set where the library covers the board (the phone drawer): adding closes it and scrolls to the new tile.
 */
export default function Library({onCreate, onOpenTemplates, onClose}: {onCreate: (name: string) => void; onOpenTemplates: () => void; onClose: (() => void) | null}) {
  const {board} = useEditor();
  const entry = board.credit && community.find(t => t.id === board.credit?.template);
  if (entry) return <TemplateLibrary entry={entry} onCreate={onCreate} onClose={onClose}/>;
  if (board.credit?.template === AI_TEMPLATE_ID || allItems(board).some(i => i.catalogId)) return <LibraryPanel onCreate={onCreate} onClose={onClose}/>;
  return <EmptyLibrary onCreate={() => onCreate('')} onOpenTemplates={onOpenTemplates} onClose={onClose}/>;
}
