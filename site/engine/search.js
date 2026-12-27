// How the engine picks a move: minimax with alpha-beta pruning.
//
// Minimax: try every move, then every reply, then every reply to that, down to a fixed depth,
// and count the material at the end of each line. Assume both sides always pick what is best
// for them, and play the move whose worst case is the best.
//
// Alpha-beta: skip lines that cannot matter. Once one reply shows that a move is worse than a
// move we already have, the other replies need no look. The answer is exactly the same as
// without it, just sooner.

import { evaluate, HEURISTICS } from './evaluate.js';
import { WHITE } from './pieces.js';

/** @typedef {import('./position.js').Position} Position */

/** How many moves ahead the engine looks, counting both sides' moves. */
export const SEARCH_DEPTH = 6;

/** Worth more than any amount of material. A mate in fewer moves is worth slightly more. */
export const CHECKMATE = 1_000_000;

const DRAW = 0;

/** One list of moves for each level of the search, reused so that nothing is allocated. */
const moveLists = Array.from({ length: 32 }, () => new Int32Array(256));

let positionsVisited = 0;

/**
 * The best move for the side to move, or null if the game is over.
 *
 * @param {Position} position
 * @param {number} depth
 * @param {() => number} random
 */
export function findBestMove(position, depth = SEARCH_DEPTH, random = Math.random) {
  positionsVisited = 0;
  let bestMove = null;
  let bestScore = -Infinity;
  // Many moves score the same. Shuffling them once keeps the engine from playing the same game
  // every time. Only a strictly better score may replace the best move: when a move is no
  // better, alpha-beta stops early and reports a score that can look equal without being so.
  for (const move of shuffle(position.legalMoves(), random)) {
    position.play(move);
    const score = -search(position, depth - 1, -Infinity, -bestScore, 1);
    position.undo();
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  return { move: bestMove, score: bestScore, positions: positionsVisited };
}

/**
 * The score of a position for the side to move, looking `depth` moves ahead. What is good for
 * one side is equally bad for the other, so a reply's score is the opponent's with its sign
 * flipped.
 *
 * @param {Position} position
 * @param {number} depth
 * @param {number} alpha The score the side to move is already sure of elsewhere.
 * @param {number} beta The most the opponent will allow. Beyond it, they avoid this position.
 * @param {number} ply Moves played since the position on the board.
 * @returns {number}
 */
function search(position, depth, alpha, beta, ply) {
  positionsVisited++;
  if (depth === 0) return materialForMover(position);
  if (isDraw(position)) return DRAW;
  if (depth === 1 && HEURISTICS.length === 0) return bestLastMove(position, beta, ply);

  const moves = moveLists[ply];
  const inCheck = position.isInCheck();
  let bestScore = -Infinity;

  // Captures come first. They are the moves most likely to be best, and the sooner a good move
  // is found, the more of the others can be skipped.
  const captureCount = position.listCaptures(moves, 0);
  let moveCount = captureCount;
  for (let i = 0; ; i++) {
    if (i === captureCount) moveCount = position.listQuietMoves(moves, captureCount);
    if (i === moveCount) break;
    if (i < captureCount) bringBestForward(moves, i, captureCount);
    const move = moves[i];
    if (!position.isLegal(move, inCheck)) continue;

    position.play(move);
    const score = -search(position, depth - 1, -beta, -Math.max(alpha, bestScore), ply + 1);
    position.undo();
    if (score > bestScore) bestScore = score;
    if (bestScore >= beta) return bestScore;
  }
  return bestScore === -Infinity ? scoreWithNoMoves(inCheck, ply) : bestScore;
}

/**
 * The last move of a line does not need to be played. When only material counts, the best last
 * move is the one that wins the most, and any move that wins nothing leaves the count as it is.
 *
 * @param {Position} position
 * @param {number} beta
 * @param {number} ply
 */
function bestLastMove(position, beta, ply) {
  const moves = moveLists[ply];
  const inCheck = position.isInCheck();
  const material = materialForMover(position);
  // Already too good for the opponent to allow, so how much more could be won does not matter.
  if (material >= beta && position.hasLegalQuietMove(moves, inCheck)) return material;

  let bestGain = -Infinity;
  const captureCount = position.listCaptures(moves, 0);
  for (let i = 0; i < captureCount; i++) {
    const gain = position.materialGain(moves[i]);
    if (gain > bestGain && position.isLegal(moves[i], inCheck)) bestGain = gain;
  }
  if (bestGain < 0 && position.hasLegalQuietMove(moves, inCheck)) bestGain = 0;
  return bestGain === -Infinity ? scoreWithNoMoves(inCheck, ply) : material + bestGain;
}

/** @param {Position} position */
function materialForMover(position) {
  const score = evaluate(position);
  return position.turn === WHITE ? score : -score;
}

/** @param {boolean} inCheck @param {number} ply */
function scoreWithNoMoves(inCheck, ply) {
  return inCheck ? ply - CHECKMATE : DRAW;
}

/** @param {Position} position */
function isDraw(position) {
  // Right after a capture or a pawn move nothing can have repeated, and only then can there
  // newly be too little material left to win.
  if (position.halfmoveClock === 0) return position.isInsufficientMaterial();
  if (position.isThreefoldRepetition()) return true;
  // Checkmate on the last move of the 50 still wins.
  return position.halfmoveClock >= 100 && position.legalMoves().length > 0;
}

/**
 * Swaps the most promising capture from here on into this place.
 *
 * @param {Int32Array} moves
 * @param {number} start
 * @param {number} end
 */
function bringBestForward(moves, start, end) {
  let best = start;
  for (let i = start + 1; i < end; i++) if (moves[i] > moves[best]) best = i;
  const move = moves[best];
  moves[best] = moves[start];
  moves[start] = move;
}

/**
 * @template T
 * @param {T[]} list
 * @param {() => number} random
 */
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
