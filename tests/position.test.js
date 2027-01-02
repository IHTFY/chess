import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { moveName, Position, squareFromName, START_FEN } from '../site/engine/position.js';
import { seededRandom } from './seeded-random.js';

/** @param {Position} position @param {string} name */
function play(position, name) {
  const move = position.legalMoves().find((candidate) => moveName(candidate) === name);
  assert.ok(move !== undefined, `${name} should be legal in ${position.fen()}`);
  position.play(move);
}

/**
 * Counts every line of legal moves of a given length. The right counts for these positions are
 * well known, and one missing or extra move anywhere changes them.
 *
 * @param {Position} position
 * @param {number} depth
 * @returns {number}
 */
function countLines(position, depth) {
  const moves = position.legalMoves();
  if (depth === 1) return moves.length;
  let count = 0;
  for (const move of moves) {
    position.play(move);
    count += countLines(position, depth - 1);
    position.undo();
  }
  return count;
}

const KNOWN_COUNTS = [
  { name: 'the starting position', depth: 4, count: 197_281, fen: START_FEN },
  {
    name: 'castling and pins',
    depth: 3,
    count: 97_862,
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  },
  {
    name: 'en passant that opens a line to the king',
    depth: 4,
    count: 43_238,
    fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  },
  {
    name: 'promotions in both directions',
    depth: 4,
    count: 422_333,
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  },
  {
    name: 'promotion with a capture next to the king',
    depth: 3,
    count: 62_379,
    fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
  },
];

for (const { name, depth, count, fen } of KNOWN_COUNTS) {
  test(`finds every legal move: ${name}`, () => {
    assert.equal(countLines(new Position(fen), depth), count);
  });
}

test('agrees with chess.js on every move list of random games', () => {
  const random = seededRandom(2026);
  const games = Number(process.env.GAMES ?? 30);
  for (let game = 0; game < games; game++) {
    const theirs = new Chess();
    const ours = new Position();
    while (!theirs.insufficient_material() && ours.halfmoveClock < 100) {
      const moves = ours.legalMoves();
      const theirNames = theirs
        .moves({ verbose: true })
        .map((move) => move.from + move.to + (move.promotion ?? ''));
      assert.deepEqual(moves.map(moveName).sort(), theirNames.sort(), ours.fen());
      assert.equal(ours.isInCheck(), theirs.in_check(), ours.fen());
      assert.equal(ours.isInsufficientMaterial(), false, ours.fen());
      if (moves.length === 0) break;

      const move = moves[Math.floor(random() * moves.length)];
      ours.play(move);
      const name = moveName(move);
      theirs.move({ from: name.slice(0, 2), to: name.slice(2, 4), promotion: name[4] });
      // The en passant field is left out: chess.js fills it in even when no pawn can capture.
      const fields = theirs.fen().split(' ');
      fields[3] = ours.fen().split(' ')[3];
      assert.equal(ours.fen(), fields.join(' '));
    }
    assert.equal(ours.isInsufficientMaterial(), theirs.insufficient_material(), ours.fen());
  }
});

test('taking back a whole game restores every position on the way', () => {
  const random = seededRandom(7);
  const position = new Position();
  const snapshot = () => [
    position.fen(),
    position.material,
    position.fingerprintA,
    position.fingerprintB,
    position.whiteKing,
    position.blackKing,
  ];
  const before = [];
  for (let moves = position.legalMoves(); moves.length > 0 && before.length < 400; ) {
    before.push(snapshot());
    position.play(moves[Math.floor(random() * moves.length)]);
    moves = position.legalMoves();
  }
  assert.ok(before.length > 50);
  while (before.length > 0) {
    position.undo();
    assert.deepEqual(snapshot(), before.pop());
  }
});

test('the fingerprint and material kept move by move match a board set up from scratch', () => {
  const random = seededRandom(11);
  for (let game = 0; game < 20; game++) {
    const position = new Position();
    for (let moves = position.legalMoves(); moves.length > 0 && position.ply < 200; ) {
      position.play(moves[Math.floor(random() * moves.length)]);
      const fresh = new Position(position.fen());
      assert.equal(position.fingerprintA, fresh.fingerprintA, position.fen());
      assert.equal(position.fingerprintB, fresh.fingerprintB, position.fen());
      assert.equal(position.material, fresh.material, position.fen());
      moves = position.legalMoves();
    }
  }
});

test('repetition counts the third time, not the second', () => {
  const position = new Position();
  const shuffleKnights = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  for (const name of shuffleKnights) play(position, name);
  assert.equal(position.isThreefoldRepetition(), false);
  for (const name of shuffleKnights) play(position, name);
  assert.equal(position.isThreefoldRepetition(), true);
  position.undo();
  assert.equal(position.isThreefoldRepetition(), false);
});

test('losing the right to castle makes the same board a different position', () => {
  const position = new Position('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const shuffleKings = ['e1e2', 'e8e7', 'e2e1', 'e7e8'];
  for (const name of [...shuffleKings, ...shuffleKings]) play(position, name);
  assert.equal(position.isThreefoldRepetition(), false);
  for (const name of shuffleKings) play(position, name);
  assert.equal(position.isThreefoldRepetition(), true);
});

test('an en passant square only counts when a pawn can capture there', () => {
  const position = new Position();
  play(position, 'e2e4');
  assert.equal(position.enPassant, 0);
  play(position, 'a7a6');
  play(position, 'e4e5');
  play(position, 'd7d5');
  assert.equal(position.enPassant, squareFromName('d6'));
});

test('an invalid en passant square in a FEN does not create a pawn on the board', () => {
  const fen = '4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1';
  const position = new Position(fen);
  assert.equal(position.fen(), fen);
});

const MATERIAL = [
  ['8/8/4k3/8/8/3K4/8/8 w - - 0 1', true, 'bare kings'],
  ['8/8/4k3/8/8/3KN3/8/8 w - - 0 1', true, 'one knight'],
  ['8/8/4kb2/8/8/3K4/8/8 w - - 0 1', true, 'one bishop'],
  ['8/8/4kb2/8/8/3KB3/8/8 w - - 0 1', true, 'bishops on the same color'],
  ['8/8/4k1b1/8/8/3KB3/8/8 w - - 0 1', false, 'bishops on different colors'],
  ['8/8/4kn2/8/8/3KN3/8/8 w - - 0 1', false, 'a knight each'],
  ['8/8/4k3/8/8/3KP3/8/8 w - - 0 1', false, 'one pawn'],
];

for (const [fen, expected, name] of /** @type {[string, boolean, string][]} */ (MATERIAL)) {
  test(`material left to win with: ${name}`, () => {
    assert.equal(new Position(fen).isInsufficientMaterial(), expected);
  });
}

test('insufficient material stays exact across captures, promotions, and undos', () => {
  // White has a dark-square bishop on e3; promoting on a8 (light) gives opposite-colored bishops.
  const position = new Position('4k3/P7/8/8/8/3KB3/8/8 w - - 0 1');
  assert.equal(position.isInsufficientMaterial(), false);
  play(position, 'a7a8b');
  assert.equal(position.isInsufficientMaterial(), false);
  position.undo();
  assert.equal(position.isInsufficientMaterial(), false);

  // Promoting on b8 (dark) leaves two dark-square bishops: insufficient material.
  const sameColor = new Position('4k3/1P6/8/8/8/3KB3/8/8 w - - 0 1');
  assert.equal(sameColor.isInsufficientMaterial(), false);
  play(sameColor, 'b7b8b');
  assert.equal(sameColor.isInsufficientMaterial(), true);
  sameColor.undo();
  assert.equal(sameColor.isInsufficientMaterial(), false);

  // Capturing the last rook leaves bare kings, and undoing restores sufficiency.
  const captureLast = new Position('4k3/8/8/8/8/4r3/4K3/8 w - - 0 1');
  assert.equal(captureLast.isInsufficientMaterial(), false);
  play(captureLast, 'e2e3');
  assert.equal(captureLast.isInsufficientMaterial(), true);
  captureLast.undo();
  assert.equal(captureLast.isInsufficientMaterial(), false);
});

test('givesQuietCheck matches playing each quiet move across random games and castling', () => {
  const random = seededRandom(99);
  const fens = [
    START_FEN,
    '2rk1r2/2p1p3/4B3/8/8/8/8/R3K3 w Q - 0 1',
    '4rk1r/4p1p1/8/8/8/8/8/4K2R w K - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  ];
  for (const fen of fens) {
    const position = new Position(fen);
    for (let ply = 0; ply < 80; ply++) {
      const list = new Int32Array(256);
      const inCheck = position.isInCheck();
      const quietCount = position.listQuietMoves(list, 0, inCheck);
      for (let i = 0; i < quietCount; i++) {
        const move = list[i];
        if (!position.isLegal(move, inCheck)) continue;
        const predicted = position.givesQuietCheck(move);
        position.play(move);
        const actual = position.isInCheck();
        position.undo();
        assert.equal(predicted, actual, `${moveName(move)} in ${position.fen()}`);
      }
      const moves = position.legalMoves();
      if (moves.length === 0) break;
      position.play(moves[Math.floor(random() * moves.length)]);
    }
  }
});
