import assert from 'node:assert/strict';
import test from 'node:test';
import { Game } from '../site/app/game.js';
import { describeMove, notationOf } from '../site/app/notation.js';
import { moveName, Position } from '../site/engine/position.js';

/** @param {string} fen @param {string} name Such as "e2e4". */
function describe(fen, name) {
  const position = new Position(fen);
  const move = position.legalMoves().find((candidate) => moveName(candidate) === name);
  assert.ok(move !== undefined);
  return describeMove(position, move);
}

test('a stored game stops where the game ended', () => {
  const thereAndBack = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const game = Game.fromMoveNames([...thereAndBack, ...thereAndBack, 'e2e4']);
  assert.equal(game.played.length, 8);
  assert.equal(game.result?.reason, 'Same position three times');
});

test('a stored game stops at a move that is not legal', () => {
  assert.deepEqual(Game.fromMoveNames(['e2e4', 'e2e4', 'e7e5']).moveNames, ['e2e4']);
});

test('moves in words name what was taken and what a pawn became', () => {
  assert.equal(describe('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6'), 'pawn e5 to d6, takes pawn');
  assert.equal(
    describe('3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1', 'e7d8n'),
    'pawn e7 to d8, takes rook, becomes a knight',
  );
  assert.equal(describe('4k3/8/8/8/8/8/8/4K1N1 w - - 0 1', 'g1f3'), 'knight g1 to f3');
});

test('notation disambiguates rival pieces identically with precomputed legal moves', () => {
  const cases = [
    ['4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'a1d1', 'Rad1'],
    ['4k3/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a1a3', 'R1a3'],
    ['4k3/8/8/Q3Q3/8/8/8/Q3K3 w - - 0 1', 'a5c3', 'Qa5c3'],
  ];
  for (const [fen, name, expected] of cases) {
    const position = new Position(fen);
    const legalMoves = position.legalMoves();
    const move = legalMoves.find((candidate) => moveName(candidate) === name);
    assert.ok(move !== undefined);
    assert.equal(notationOf(position, move), expected);
    assert.equal(notationOf(position, move, legalMoves), expected);
  }
});
