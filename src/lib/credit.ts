// Whether the template author's name (and the QR code) may go beside a board, on screen and in exports alike.
// Only text that passed Bilibili's content check gets it, and only without uploaded pictures (the check can't
// see images), so nobody can attach an author's name to content they never approved.
import {allItems, boardText} from './board.ts';
import type {Board} from './board.ts';
import {screen, useScreening} from './screening.ts';
import type {Screening} from './toySdk.ts';

export type Credit = 'shown' | 'uploads' | 'unchecked' | 'rejected';

export function creditOf(board: Board, verdict: Screening | 'pending'): Credit {
  if (verdict === 'rejected') return 'rejected';
  if (allItems(board).some(item => item.image)) return 'uploads';
  return verdict === 'passed' ? 'shown' : 'unchecked';
}

export const creditState = async (board: Board) => creditOf(board, await screen(boardText(board)));

export const useCreditShown = (board: Board) => creditOf(board, useScreening(boardText(board))) === 'shown';
