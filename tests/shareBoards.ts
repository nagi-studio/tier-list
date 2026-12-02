// Example boards for share-code tests and length measurements (built the way the app builds them).
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState, makeRows} from '../src/lib/board.ts';
import type {Board, Credit, TemplateBoard} from '../src/lib/board.ts';
import {aiTemplate} from '../src/lib/builtins.ts';
import {creditFor, community} from '../src/lib/community.ts';
import {boardToTemplate, normalizeTemplate, templateToBoard} from '../src/lib/template.ts';
import type {Template} from '../src/lib/template.ts';
import {newItemId} from '../src/lib/ids.ts';
import {mapNonEmpty} from '../src/lib/nonEmpty.ts';
import {must} from './helpers.ts';

/** Every pool item goes into the first `tiers` rows in turn, like a player dragging them down the list. */
function roundRobin(board: TemplateBoard, tiers = board.rows.length): Board {
  const rows = mapNonEmpty(board.rows, (row, r) => ({...row, items: board.pool.filter((_, i) => i % tiers === r)}));
  return {...initialState(), ...board, rows, pool: []};
}
const toTemplate = (board: Board) => ({template: boardToTemplate(board).template, credit: board.credit});

export const aiBoard = () => toTemplate(roundRobin(aiTemplate(initialState()), 5));
export function communityBoard(id: string) {
  const template = must(normalizeTemplate(JSON.parse(readFileSync(join(import.meta.dir, '../public/community', `${id}.json`), 'utf8'))).template);
  return toTemplate(roundRobin(templateToBoard(template, creditFor(must(community.find(t => t.id === id))))));
}
export const SNACKS = ['薯片', '辣条', '巧克力', '果冻', '饼干', '瓜子', '牛肉干', '海苔', 'QQ糖', '棒棒糖', '蛋黄派', '锅巴', '豆干', '鸭脖', '雪饼'];
export const snackBoard = () => toTemplate(roundRobin({title: '零食排位', rows: makeRows('cn'), pool: SNACKS.map(name => ({id: newItemId(), name}))}));

export const exampleBoards = (): Record<string, {template: Template; credit?: Credit}> => ({
  ai: aiBoard(), drinks: communityBoard('drinks'), 'programming-languages': communityBoard('programming-languages'), snacks: snackBoard(),
});
