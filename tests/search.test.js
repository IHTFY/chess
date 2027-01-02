import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, HEURISTICS } from '../site/engine/evaluate.js';
import { WHITE } from '../site/engine/pieces.js';
import { moveName, Position } from '../site/engine/position.js';
import { CHECKMATE, findBestMove } from '../site/engine/search.js';
import { BENCH_POSITIONS } from '../tools/bench-positions.js';
import { seededRandom } from './seeded-random.js';

/** @param {number | null} move */
const nameOf = (move) => (move === null ? 'none' : moveName(move));

/**
 * Minimax with nothing skipped: every line is played out. Slow, but too simple to be wrong.
 *
 * @param {Position} position
 * @param {number} depth
 * @param {number} ply
 * @returns {number}
 */
function plainMinimax(position, depth, ply = 0) {
  const sign = position.turn === WHITE ? 1 : -1;
  if (depth === 0) return sign * evaluate(position);
  const moves = position.legalMoves();
  if (moves.length === 0) return position.isInCheck() ? ply - CHECKMATE : 0;
  const isDraw =
    position.isThreefoldRepetition() ||
    position.isInsufficientMaterial() ||
    position.halfmoveClock >= 100;
  if (isDraw && ply > 0) return 0;
  let best = -Infinity;
  for (const move of moves) {
    position.play(move);
    best = Math.max(best, -plainMinimax(position, depth - 1, ply + 1));
    position.undo();
  }
  return best;
}

/** Endings where mate, stalemate, promotion, and the 50-move rule are all close. */
const ENDINGS = [
  '7k/5Q2/8/8/8/8/8/K7 w - - 0 1',
  '8/8/8/8/8/5k2/2q5/7K b - - 0 1',
  '8/P6k/8/8/8/8/p6K/8 w - - 0 1',
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  '8/8/8/8/8/2k5/2p5/2K5 b - - 0 1',
  '7k/8/5K2/6Q1/8/8/8/8 w - - 97 80',
  '4k3/8/8/8/8/8/3R4/4K3 w - - 98 80',
  '8/8/4k3/8/3b4/8/4P3/4K3 b - - 0 1',
  '8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1',
  '8/8/4k3/8/8/3KB3/8/8 w - - 1 40',
  '8/8/8/8/2ppp3/1ppkp1N1/4N3/R3K3 w Q - 0 1',
];
const POSITIONS = [...BENCH_POSITIONS.map(({ fen }) => fen), ...ENDINGS];

/** @param {number} depth */
function compareWithPlainMinimax(depth) {
  const random = seededRandom(depth);
  for (const fen of POSITIONS) {
    const position = new Position(fen);
    const { score, move } = findBestMove(position, depth, random);
    // Adding 0 turns JavaScript's -0 into 0, which strict comparison tells apart.
    assert.equal(score + 0, plainMinimax(position, depth) + 0, `depth ${depth} in ${fen}`);
    // The move itself must earn that score, not only be reported with it.
    assert.ok(move !== null);
    position.play(move);
    const earned = -plainMinimax(position, depth - 1, 1);
    assert.equal(earned + 0, score + 0, `${nameOf(move)} in ${fen}`);
    position.undo();
    assert.equal(position.fen(), new Position(fen).fen());
  }
}

for (const depth of [1, 2, 3]) {
  test(`scores depth ${depth} exactly like minimax without pruning`, () => {
    compareWithPlainMinimax(depth);
  });
}

test('still scores exactly with a heuristic added', () => {
  /** @param {Position} position */
  const mobilityOfKings = (position) => (position.whiteKing % 7) - (position.blackKing % 5);
  HEURISTICS.push(mobilityOfKings);
  try {
    for (const depth of [1, 2, 3]) compareWithPlainMinimax(depth);
  } finally {
    HEURISTICS.pop();
  }
});

test('the shortcut on the last move changes nothing but the time', () => {
  const quick = POSITIONS.map((fen) => findBestMove(new Position(fen), 4, seededRandom(4)));
  HEURISTICS.push(() => 0);
  try {
    const full = POSITIONS.map((fen) => findBestMove(new Position(fen), 4, seededRandom(4)));
    assert.deepEqual(
      quick.map(({ move, score }) => ({ move, score })),
      full.map(({ move, score }) => ({ move, score })),
    );
  } finally {
    HEURISTICS.pop();
  }
});

test('depth 6 root ordering and shortcuts match the unshortened search on endings', () => {
  const sample = [
    '7k/5Q2/8/8/8/8/8/K7 w - - 0 1',
    '8/P6k/8/8/8/8/p6K/8 w - - 0 1',
    '8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1',
    '8/5pk1/p5p1/1p5p/1P2P2P/P4KP1/5P2/8 b - - 0 40',
  ];
  const quick = sample.map((fen) => findBestMove(new Position(fen), 6, seededRandom(6)));
  HEURISTICS.push(() => 0);
  try {
    const full = sample.map((fen) => findBestMove(new Position(fen), 6, seededRandom(6)));
    assert.deepEqual(
      quick.map(({ move, score }) => ({ move, score })),
      full.map(({ move, score }) => ({ move, score })),
    );
  } finally {
    HEURISTICS.pop();
  }
});

test('plays the mate in one, not a slower one', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const position = new Position('7k/8/5K2/8/8/8/8/6Q1 w - - 0 1');
    const { move, score } = findBestMove(position, 4, seededRandom(seed));
    assert.equal(nameOf(move), 'g1g7');
    assert.equal(score, CHECKMATE - 1);
  }
});

test('does not grab a rook when that is stalemate', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const position = new Position('7k/5r2/6K1/8/8/8/5Q2/8 w - - 0 1');
    assert.equal(nameOf(findBestMove(position, 2, seededRandom(seed)).move), 'g6f7');
  }
});

test('repeats the position when everything else loses', () => {
  const position = new Position('4k3/8/8/8/q7/8/8/4K2R b - - 0 1');
  for (const name of ['e8e7', 'h1g1', 'e7e8', 'g1h1', 'e8e7', 'h1g1', 'e7e8']) {
    const move = position.legalMoves().find((candidate) => nameOf(candidate) === name);
    assert.ok(move !== undefined);
    position.play(move);
  }
  const { move, score } = findBestMove(position, 3, seededRandom(1));
  assert.equal(nameOf(move), 'g1h1');
  assert.equal(score + 0, 0);
});

test('has no move to offer once the game is over', () => {
  const foolsMate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
  assert.equal(findBestMove(new Position(foolsMate), 3).move, null);
});

test('treats insufficient material as a draw even when halfmoveClock starts above zero', () => {
  const position = new Position('8/8/4k3/8/8/3KB3/8/8 w - - 1 40');
  for (const depth of [2, 3, 4]) {
    const { score } = findBestMove(position, depth, seededRandom(depth));
    assert.equal(score + 0, 0, `depth ${depth}`);
  }
});

test('finds a quiet castling checkmate at depth 2 and depth 3', () => {
  const position = new Position('8/8/8/8/2ppp3/1ppkp1N1/4N3/R3K3 w Q - 0 1');
  for (const depth of [2, 3]) {
    const { move, score } = findBestMove(position, depth, seededRandom(depth));
    assert.equal(nameOf(move), 'e1c1');
    assert.equal(score, CHECKMATE - 1);
  }
});

test('returns no move when asked to search depth 0', () => {
  const { move, score, positions } = findBestMove(new Position(), 0);
  assert.equal(move, null);
  assert.equal(score, 0);
  assert.equal(positions, 0);
});
