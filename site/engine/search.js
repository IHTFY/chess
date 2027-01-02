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
import { MAX_MOVE_GAIN } from './position.js';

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
  if (depth < 1) return { move: null, score: materialForMover(position), positions: 0 };
  const moves = shuffle(position.legalMoves(), random);
  if (depth >= 4 && moves.length > 1) orderRootMoves(position, moves, depth);
  let bestMove = null;
  let bestScore = -Infinity;
  // Many moves score the same. Shuffling them first keeps the engine from playing the same game
  // every time. Only a strictly better score may replace the best move: when a move is no
  // better, alpha-beta stops early and reports a score that can look equal without being so.
  for (const move of moves) {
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
 * Sorts root moves by a quick two-move look so obvious blunders go last and immediate wins go
 * first, keeping equal-scoring moves in their shuffled order. At depth 6 or more, it also runs
 * a search two plies shallower and tries that winner first.
 *
 * @param {Position} position
 * @param {number[]} moves
 * @param {number} depth
 */
function orderRootMoves(position, moves, depth) {
  const scores = new Map();
  for (const move of moves) {
    position.play(move);
    scores.set(move, -search(position, 1, -Infinity, Infinity, 1));
    position.undo();
  }
  moves.sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
  if (depth < 6) return;
  let bestIndex = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < moves.length; i++) {
    position.play(moves[i]);
    const score = -search(position, depth - 3, -Infinity, -bestScore, 1);
    position.undo();
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  if (bestIndex > 0) {
    const [best] = moves.splice(bestIndex, 1);
    moves.unshift(best);
  }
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
  // If a quicker checkmate has already been found, nothing here can beat it.
  if (alpha >= CHECKMATE - ply - 1) return alpha;
  if (beta <= ply - CHECKMATE) return beta;
  if (isDraw(position)) return DRAW;
  if (depth === 1 && HEURISTICS.length === 0) return bestLastMove(position, alpha, beta, ply);

  const moves = moveLists[ply];
  const inCheck = position.isInCheck();
  const canSkipQuiet = depth === 2 && HEURISTICS.length === 0;
  const standPat = position.turn === WHITE ? position.material : -position.material;
  let bestScore = -Infinity;

  // Captures come first. They are the moves most likely to be best, and the sooner a good move
  // is found, the more of the others can be skipped.
  const captureCount = position.listCaptures(moves, 0);
  for (let i = 0; i < captureCount; i++) {
    bringBestForward(moves, i, captureCount);
    const move = moves[i];
    if (!position.isLegal(move, inCheck)) continue;

    position.play(move);
    const score = -search(position, depth - 1, -beta, -Math.max(alpha, bestScore), ply + 1);
    position.undo();
    if (score > bestScore) bestScore = score;
    if (bestScore >= beta) return bestScore;
  }

  // Quiet moves come next. With two plies left and only material counting, a non-checking quiet
  // move leaves material unchanged, so once our bound is at least a draw and at least our
  // material, the opponent's stand-pat reply prevents any non-checking quiet move from beating it.
  const moveCount = position.listQuietMoves(moves, captureCount, inCheck);
  for (let i = captureCount; i < moveCount; i++) {
    const move = moves[i];
    if (canSkipQuiet) {
      const bound = Math.max(alpha, bestScore);
      if (bound >= 0 && standPat <= bound && !position.givesQuietCheck(move)) {
        if (bestScore === -Infinity && position.isLegal(move, inCheck)) bestScore = alpha;
        continue;
      }
    }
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
 * @param {number} alpha
 * @param {number} beta
 * @param {number} ply
 */
function bestLastMove(position, alpha, beta, ply) {
  const material = position.turn === WHITE ? position.material : -position.material;
  // When quiet moves cannot beat alpha, only a capture or promotion that crosses alpha matters.
  if (material <= alpha) {
    /** @type {boolean | null} */
    let inCheck = null;
    if (alpha < 0) {
      inCheck = position.isInCheck();
      if (!position.hasLegalQuietMove(inCheck)) {
        const gain = position.bestCaptureGain(0, beta - material, inCheck);
        return gain > 0 ? material + gain : scoreWithNoMoves(inCheck, ply);
      }
    }
    if (material + MAX_MOVE_GAIN <= alpha) return alpha;
    const minGain = alpha - material;
    const gain = position.bestCaptureGain(minGain, beta - material, inCheck);
    return gain > minGain ? material + gain : alpha;
  }

  const inCheck = position.isInCheck();
  if (material >= beta) {
    // Already too good for the opponent to allow, so how much more could be won does not matter.
    if (!inCheck && beta <= 0) return Math.min(material, 0);
    if (position.hasLegalQuietMove(inCheck)) return material;
    const gain = position.bestCaptureGain(0, beta - material, inCheck);
    return gain > 0 ? material + gain : scoreWithNoMoves(inCheck, ply);
  }

  const gain = position.bestCaptureGain(0, beta - material, inCheck);
  if (gain > 0) return material + gain;
  return position.hasLegalQuietMove(inCheck) ? material : scoreWithNoMoves(inCheck, ply);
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
  if (position.isInsufficientMaterial()) return true;
  if (position.halfmoveClock < 8) return false;
  if (position.isThreefoldRepetition()) return true;
  // Checkmate on the last move of the 50 still wins.
  return position.halfmoveClock >= 100 && (!position.isInCheck() || position.hasAnyLegalMove(true));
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
