// Every template source in one place: the built-in ones that live in code (the AI one follows the synced model
// catalog), the blank board, and community templates from templates/.
import type {Board, Credit, TemplateBoard} from './board.ts';
import {allItems, fromCatalog, initialState, replaceContestants} from './board.ts';
import {flagships, models, onePerProvider} from './catalog.ts';
import {community, creditFor, loadCommunity} from './community.ts';
import {AI_TEMPLATE_ID, TOY_AUTHOR} from './constants.ts';
import {templateIdSchema} from './ids.ts';
import {templateToBoard} from './template.ts';

export {community};
export type {CommunityEntry} from './community.ts';

export const AI_TITLE = '2026 AI 大模型排位';
export const aiCredit: Credit = {template: templateIdSchema.parse(AI_TEMPLATE_ID), author: TOY_AUTHOR.name, bilibili: TOY_AUTHOR.bilibili};
const BLANK_ID = 'blank', BLANK_TITLE = '我的 Tier List';

/** First-visit board: the AI flagship template, credited to the Toy author. */
export const starterBoard = (): Board => ({...initialState(models), credit: aiCredit});

/**
 * Boards saved before credits existed: if they hold models from the AI library, they came from the built-in
 * AI template, so credit its author.
 */
export const creditLegacyBoard = (board: Board): Board =>
  board.credit || !allItems(board).some(item => item.catalogId) ? board : {...board, credit: aiCredit};

/** The AI template applied to a board: current tiers, flagship models, author credit. */
export const aiTemplate = (board: Board): TemplateBoard => ({...replaceContestants({board, title: AI_TITLE, pool: flagships.map(fromCatalog)}), credit: aiCredit});

/** Cards for the built-in templates in the template center; pass `id` to resolveTemplate. */
export const builtinCards = [
  {id: AI_TEMPLATE_ID, title: 'AI 大模型', description: `当下 AA 榜单前列的 ${flagships.length} 个旗舰模型`, preview: onePerProvider(flagships, 5), count: flagships.length,
    author: TOY_AUTHOR.name, bilibili: TOY_AUTHOR.bilibili},
  {id: BLANK_ID, title: '空白', description: '从零开始，排什么都行', preview: [{name: '空'}]},
];

export type ResolvedTemplate = {title: string; count: number; credit?: Credit; toBoard: (current: Board) => TemplateBoard};

/** Any template by id (AI, blank or community), ready to apply to the current board. Rejects with a readable message. */
export async function resolveTemplate(id: string): Promise<ResolvedTemplate> {
  if (id === AI_TEMPLATE_ID) return {title: AI_TITLE, count: flagships.length, credit: aiCredit, toBoard: aiTemplate};
  if (id === BLANK_ID) return {title: BLANK_TITLE, count: 0, toBoard: board => replaceContestants({board, title: BLANK_TITLE, pool: []})};
  const entry = community.find(t => t.id === id);
  if (!entry) throw Error('这个模板不存在或已下架');
  const template = await loadCommunity(entry.id), credit = creditFor(entry);
  return {title: template.title, count: template.items.length, credit, toBoard: () => templateToBoard(template, credit)};
}
