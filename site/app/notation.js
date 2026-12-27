// Writes moves the way chess players do.

import { EMPTY, KING, kindOf, PAWN } from '../engine/pieces.js';
import {
  columnOf,
  fromSquare,
  letterOf,
  promotionOf,
  rowOf,
  squareName,
  toSquare,
} from '../engine/position.js';

/** @typedef {import('../engine/position.js').Position} Position */

const KIND_NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

/** @param {number} piece */
export const kindName = (piece) => KIND_NAMES[kindOf(piece)];

/** @param {number} kind */
const kindLetter = (kind) => letterOf(kind).toUpperCase();

/**
 * The move in standard notation, such as Nf3 or exd8=Q, without the mark for check.
 *
 * @param {Position} position The position before the move.
 * @param {number} move
 */
export function notationOf(position, move) {
  const from = fromSquare(move);
  const to = toSquare(move);
  const kind = kindOf(position.board[from]);
  if (kind === KING && Math.abs(to - from) === 2) return to > from ? 'O-O' : 'O-O-O';

  const isCapture = position.board[to] !== EMPTY || (kind === PAWN && to === position.enPassant);
  const target = (isCapture ? 'x' : '') + squareName(to);
  if (kind !== PAWN) return kindLetter(kind) + whichPiece(position, move) + target;
  const promotion = promotionOf(move) ? `=${kindLetter(promotionOf(move))}` : '';
  return (isCapture ? squareName(from).charAt(0) : '') + target + promotion;
}

/**
 * What tells this piece apart when another of its kind could go to the same square: its column
 * if that is enough, else its row, else both.
 *
 * @param {Position} position
 * @param {number} move
 */
function whichPiece(position, move) {
  const from = fromSquare(move);
  const rivals = position
    .legalMoves()
    .filter((other) => toSquare(other) === toSquare(move) && fromSquare(other) !== from)
    .map(fromSquare)
    .filter((square) => position.board[square] === position.board[from]);
  if (rivals.length === 0) return '';
  const name = squareName(from);
  if (rivals.every((square) => columnOf(square) !== columnOf(from))) return name.charAt(0);
  if (rivals.every((square) => rowOf(square) !== rowOf(from))) return name.charAt(1);
  return name;
}
