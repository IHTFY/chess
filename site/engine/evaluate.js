// How good is a position? This file decides, and nothing else in the engine does.
//
// The engine only counts material. To teach it something new, write a function that takes a
// position and returns points (positive is good for White, negative is good for Black) and
// add it to HEURISTICS. The search picks it up without any other change.

import { BISHOP, BLACK, KING, kindOf, KNIGHT, PAWN, QUEEN, ROOK } from './pieces.js';

/** @typedef {import('./position.js').Position} Position */

/** What each piece is worth. Both kings are always on the board, so their value cancels out. */
export const PIECE_VALUES = {
  [PAWN]: 15,
  [KNIGHT]: 80,
  [BISHOP]: 85,
  [ROOK]: 130,
  [QUEEN]: 260,
  [KING]: 1000,
};

/**
 * Anything beyond material goes here, for example:
 *
 *   function bishopPair(position) { return ...; }
 *   export const HEURISTICS = [bishopPair];
 *
 * While the list is empty the search skips moves on the last two plies when material alone settles
 * them (see `search` and `bestLastMove` in search.js). With a heuristic in the list it has to play
 * those moves out, which is slower, so lower SEARCH_DEPTH if the engine then takes too long.
 *
 * @type {((position: Position) => number)[]}
 */
export const HEURISTICS = [];

/**
 * Points for White minus points for Black. The position keeps its material total up to date as
 * pieces are captured, so there is no need to walk the board here.
 *
 * @param {Position} position
 */
export function evaluate(position) {
  let score = position.material;
  for (let i = 0; i < HEURISTICS.length; i++) score += HEURISTICS[i](position);
  return score;
}

/** @param {number} piece The same values, but negative for a black piece. */
export function signedValue(piece) {
  const value = PIECE_VALUES[/** @type {keyof typeof PIECE_VALUES} */ (kindOf(piece))];
  return piece & BLACK ? -value : value;
}
