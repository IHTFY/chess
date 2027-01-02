// One game: its position, the moves that led there, and how it ended.

import { BLACK, WHITE } from '../engine/pieces.js';
import { moveName, Position } from '../engine/position.js';
import { notationOf } from './notation.js';

/** @typedef {{ move: number, notation: string }} PlayedMove */
/** @typedef {{ winner: number | null, reason: string }} Result */

export class Game {
  position = new Position();
  /** @type {PlayedMove[]} */
  played = [];
  legalMoves = this.position.legalMoves();

  /** @param {number} move */
  play(move) {
    const notation = notationOf(this.position, move, this.legalMoves);
    this.position.play(move);
    this.legalMoves = this.position.legalMoves();
    this.played.push({ move, notation: notation + this.#checkMark() });
  }

  #checkMark() {
    if (!this.position.isInCheck()) return '';
    return this.legalMoves.length === 0 ? '#' : '+';
  }

  undo() {
    this.position.undo();
    this.played.pop();
    this.legalMoves = this.position.legalMoves();
  }

  /** @returns {Result | null} */
  get result() {
    const { position } = this;
    if (this.legalMoves.length === 0) {
      if (!position.isInCheck()) return { winner: null, reason: 'Stalemate' };
      return { winner: position.turn === WHITE ? BLACK : WHITE, reason: 'Checkmate' };
    }
    if (position.isInsufficientMaterial()) return { winner: null, reason: 'Too few pieces left' };
    if (position.isThreefoldRepetition()) return { winner: null, reason: 'Same position three times' };
    if (position.halfmoveClock >= 100) {
      return { winner: null, reason: '50 moves without a capture or pawn move' };
    }
    return null;
  }

  /** The moves by name, for storing. */
  get moveNames() {
    return this.played.map(({ move }) => moveName(move));
  }

  /** @param {string[]} names As `moveNames` gave them. Stops when the game is over or a move is not legal. */
  static fromMoveNames(names) {
    const game = new Game();
    for (const name of names) {
      if (game.result !== null) break;
      const move = game.legalMoves.find((candidate) => moveName(candidate) === name);
      if (move === undefined) break;
      game.play(move);
    }
    return game;
  }
}
