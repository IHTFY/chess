// The board and the rules of chess.
//
// The board is a list of squares, 16 to a row. One square up adds 16 and one square right adds
// 1, so every piece moves by adding fixed steps. The real 8 by 8 board sits in the middle, and
// the squares around it hold EDGE. A piece that walks off the board runs into EDGE and stops,
// so nothing has to check for the border.
//
// Moves are played on this one board and taken back again, never on a copy.

import { signedValue } from './evaluate.js';
import {
  BISHOP,
  BLACK,
  EDGE,
  EMPTY,
  KING,
  kindOf,
  KNIGHT,
  opponentOf,
  PAWN,
  QUEEN,
  ROOK,
  WHITE,
} from './pieces.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const UP = 16;
const NO_SQUARE = 0;
const BOARD_SIZE = 12 * UP;

/** @param {number} column 0 to 7, for a to h. @param {number} row 0 to 7, for 1 to 8. */
export const squareAt = (column, row) => (row + 2) * UP + column + 4;
/** @param {number} square */
export const columnOf = (square) => (square & 15) - 4;
/** @param {number} square */
export const rowOf = (square) => (square >> 4) - 2;
/** @param {number} square */
export const squareName = (square) => 'abcdefgh'.charAt(columnOf(square)) + String(rowOf(square) + 1);
/** @param {string} name */
export const squareFromName = (name) => squareAt(name.charCodeAt(0) - 97, Number(name[1]) - 1);

const REAL_SQUARES = Array.from({ length: 64 }, (_, i) => squareAt(i % 8, i >> 3));

/** The letters FEN uses, in the order of the kinds of piece. White's are upper case. */
const KIND_LETTERS = ' pnbrqk';

const DIAGONALS = [-17, -15, 15, 17];
const STRAIGHTS = [-16, -1, 1, 16];
const ALL_DIRECTIONS = [...DIAGONALS, ...STRAIGHTS];
const KNIGHT_JUMPS = [-33, -31, -18, -14, 14, 18, 31, 33];

/** The steps each kind of piece can take. Pawns have rules of their own. */
const STEPS = [[], [], KNIGHT_JUMPS, DIAGONALS, STRAIGHTS, ALL_DIRECTIONS, ALL_DIRECTIONS];

const PROMOTIONS = [QUEEN, ROOK, BISHOP, KNIGHT];

// ---- Moves ----
// A move is one number: the square it leaves (8 bits), the square it reaches (8 bits), and the
// piece a pawn becomes (3 bits). Captures also carry how promising they look in the bits above
// that, so comparing two captures as plain numbers says which one to try first.

const PROMISE_SHIFT = 19;
const MOVE_MASK = (1 << PROMISE_SHIFT) - 1;

/** @param {number} move */
export const fromSquare = (move) => move & 255;
/** @param {number} move */
export const toSquare = (move) => (move >> 8) & 255;
/** @param {number} move The kind of piece a pawn becomes, or 0. */
export const promotionOf = (move) => (move >> 16) & 7;

/** @param {number} move A name such as e2e4, or e7e8q for a promotion. */
export const moveName = (move) =>
  squareName(fromSquare(move)) +
  squareName(toSquare(move)) +
  KIND_LETTERS.charAt(promotionOf(move)).trim();

/**
 * Taking a big piece with a small one looks best.
 *
 * @param {number} victim
 * @param {number} attacker
 */
const promise = (victim, attacker) => (kindOf(victim) * 8 + EDGE - kindOf(attacker)) << PROMISE_SHIFT;

// ---- Castling ----
// The rights still held are four bits. A move from or to one of these squares means a king or
// a rook has moved or been captured, so the rights that need it are gone.

const WHITE_SHORT = 1;
const WHITE_LONG = 2;
const BLACK_SHORT = 4;
const BLACK_LONG = 8;
const CASTLING_LETTERS = 'KQkq';

const RIGHTS_LEFT = new Uint8Array(BOARD_SIZE).fill(15);
RIGHTS_LEFT[squareFromName('e1')] = 15 & ~(WHITE_SHORT | WHITE_LONG);
RIGHTS_LEFT[squareFromName('h1')] = 15 & ~WHITE_SHORT;
RIGHTS_LEFT[squareFromName('a1')] = 15 & ~WHITE_LONG;
RIGHTS_LEFT[squareFromName('e8')] = 15 & ~(BLACK_SHORT | BLACK_LONG);
RIGHTS_LEFT[squareFromName('h8')] = 15 & ~BLACK_SHORT;
RIGHTS_LEFT[squareFromName('a8')] = 15 & ~BLACK_LONG;

// ---- Lines ----
// LINE[to - from + 119] is the step that walks from one square to the other in a straight or
// diagonal line, or 0 if no line joins them.

const LINE = new Int8Array(239);
for (const step of ALL_DIRECTIONS) {
  for (let distance = 1; distance < 8; distance++) LINE[step * distance + 119] = step;
}

/** @param {number} from @param {number} to */
const lineBetween = (from, to) => LINE[to - from + 119];

// ---- Fingerprints ----
// Every position gets a 64-bit fingerprint (two 32-bit numbers), so repeated positions can be
// found by comparing numbers. Each piece on each square has a random number, and the
// fingerprint is all of them combined with XOR. Moving a piece only has to XOR its old number
// out and its new number in.

const PIECE_KEYS_A = randomNumbers(32 * 256, 1);
const PIECE_KEYS_B = randomNumbers(32 * 256, 2);
const CASTLING_KEYS_A = randomNumbers(16, 3);
const CASTLING_KEYS_B = randomNumbers(16, 4);
const EN_PASSANT_KEYS_A = randomNumbers(BOARD_SIZE, 5);
const EN_PASSANT_KEYS_B = randomNumbers(BOARD_SIZE, 6);
const [BLACK_TO_MOVE_A, BLACK_TO_MOVE_B] = randomNumbers(2, 7);

/**
 * The same "random" numbers every time, from a small generator (mulberry32).
 *
 * @param {number} count
 * @param {number} seed
 */
function randomNumbers(count, seed) {
  let state = seed * 0x9e3779b9;
  return Int32Array.from({ length: count }, () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return mixed ^ (mixed >>> 14);
  });
}

/** Signed piece values looked up by piece number. */
const VALUES = Int32Array.from({ length: 32 }, (_, piece) =>
  kindOf(piece) === EMPTY || kindOf(piece) === EDGE ? 0 : signedValue(piece),
);

/** The same values by kind of piece, without a sign. */
const WORTH = VALUES.map(Math.abs).subarray(WHITE, WHITE + 8);

/** Longer than any game can last under the 50-move rule. */
const MAX_PLIES = 12_000;

export class Position {
  board = new Uint8Array(BOARD_SIZE).fill(EDGE);
  /** WHITE or BLACK. */
  turn = WHITE;
  castling = 0;
  /** The square a pawn just skipped, if an enemy pawn may capture it there. */
  enPassant = NO_SQUARE;
  /** Moves by either side since the last capture or pawn move. */
  halfmoveClock = 0;
  /** White's material minus Black's. */
  material = 0;
  whiteKing = NO_SQUARE;
  blackKing = NO_SQUARE;
  fingerprintA = 0;
  fingerprintB = 0;

  /** How many moves have been played. What each of them needs to be undone is kept below. */
  ply = 0;
  #startingPly = 0;
  #moves = new Int32Array(MAX_PLIES);
  #captured = new Uint8Array(MAX_PLIES);
  #castling = new Uint8Array(MAX_PLIES);
  #enPassant = new Int16Array(MAX_PLIES);
  #halfmoveClock = new Uint16Array(MAX_PLIES);
  #material = new Int32Array(MAX_PLIES);
  #fingerprintA = new Int32Array(MAX_PLIES);
  #fingerprintB = new Int32Array(MAX_PLIES);

  /** @param {string} fen */
  constructor(fen = START_FEN) {
    const [rows, turn, castling, enPassant, halfmoveClock, moveNumber] = fen.split(' ');
    for (const square of REAL_SQUARES) this.board[square] = EMPTY;
    let square = squareAt(0, 7);
    for (const letter of rows) {
      if (letter === '/') square -= UP + 8;
      else if (letter >= '1' && letter <= '8') square += Number(letter);
      else this.#put(pieceFromLetter(letter), square++);
    }
    for (const letter of castling) {
      if (letter !== '-') this.castling |= 1 << CASTLING_LETTERS.indexOf(letter);
    }
    this.fingerprintA ^= CASTLING_KEYS_A[this.castling];
    this.fingerprintB ^= CASTLING_KEYS_B[this.castling];
    if (turn === 'b') this.#passTurn();
    if (enPassant !== '-') this.#allowEnPassant(squareFromName(enPassant));
    this.halfmoveClock = Number(halfmoveClock ?? 0);
    this.#startingPly = (Number(moveNumber ?? 1) - 1) * 2 + (turn === 'b' ? 1 : 0);
  }

  fen() {
    const rows = [];
    for (let row = 7; row >= 0; row--) {
      let text = '';
      for (let column = 0; column < 8; column++) {
        text += letterOf(this.board[squareAt(column, row)]);
      }
      rows.push(text.replace(/ +/g, (gap) => String(gap.length)));
    }
    const rights = [...CASTLING_LETTERS].filter((_, bit) => this.castling & (1 << bit)).join('');
    return [
      rows.join('/'),
      this.turn === WHITE ? 'w' : 'b',
      rights || '-',
      this.enPassant === NO_SQUARE ? '-' : squareName(this.enPassant),
      this.halfmoveClock,
      ((this.#startingPly + this.ply) >> 1) + 1,
    ].join(' ');
  }

  // ---- Playing and taking back moves ----

  /** @param {number} move */
  play(move) {
    const { board, ply, turn } = this;
    const from = fromSquare(move);
    const to = toSquare(move);
    const piece = board[from];
    const isPawn = kindOf(piece) === PAWN;
    const victimSquare = isPawn && to === this.enPassant ? to - pawnStep(turn) : to;
    const victim = board[victimSquare];

    this.#moves[ply] = move;
    this.#captured[ply] = victim;
    this.#castling[ply] = this.castling;
    this.#enPassant[ply] = this.enPassant;
    this.#halfmoveClock[ply] = this.halfmoveClock;
    this.#material[ply] = this.material;
    this.#fingerprintA[ply] = this.fingerprintA;
    this.#fingerprintB[ply] = this.fingerprintB;
    this.ply = ply + 1;

    if (victim !== EMPTY) this.#take(victim, victimSquare);
    this.#take(piece, from);
    this.#put(promotionOf(move) ? promotionOf(move) | turn : piece, to);
    if (kindOf(piece) === KING && Math.abs(to - from) === 2) {
      const [rookFrom, rookTo] = castlingRookSquares(from, to);
      this.#take(ROOK | turn, rookFrom);
      this.#put(ROOK | turn, rookTo);
    }

    this.halfmoveClock = isPawn || victim !== EMPTY ? 0 : this.halfmoveClock + 1;
    this.#forgetCastling(RIGHTS_LEFT[from] & RIGHTS_LEFT[to]);
    this.#forgetEnPassant();
    this.#passTurn();
    if (isPawn && Math.abs(to - from) === 2 * UP) this.#allowEnPassant((from + to) >> 1);
  }

  undo() {
    const { board } = this;
    const ply = --this.ply;
    const move = this.#moves[ply];
    const from = fromSquare(move);
    const to = toSquare(move);
    const victim = this.#captured[ply];

    this.turn = opponentOf(this.turn);
    this.castling = this.#castling[ply];
    this.enPassant = this.#enPassant[ply];
    this.halfmoveClock = this.#halfmoveClock[ply];
    this.material = this.#material[ply];
    this.fingerprintA = this.#fingerprintA[ply];
    this.fingerprintB = this.#fingerprintB[ply];

    const piece = promotionOf(move) ? PAWN | this.turn : board[to];
    board[to] = EMPTY;
    board[from] = piece;
    const isEnPassant = kindOf(piece) === PAWN && to === this.enPassant;
    if (victim !== EMPTY) board[isEnPassant ? to - pawnStep(this.turn) : to] = victim;

    if (kindOf(piece) !== KING) return;
    this.#rememberKing(this.turn, from);
    if (Math.abs(to - from) === 2) {
      const [rookFrom, rookTo] = castlingRookSquares(from, to);
      board[rookTo] = EMPTY;
      board[rookFrom] = ROOK | this.turn;
    }
  }

  /** @param {number} piece @param {number} square */
  #put(piece, square) {
    this.board[square] = piece;
    this.material += VALUES[piece];
    this.fingerprintA ^= PIECE_KEYS_A[(piece << 8) | square];
    this.fingerprintB ^= PIECE_KEYS_B[(piece << 8) | square];
    if (kindOf(piece) === KING) this.#rememberKing(piece & (WHITE | BLACK), square);
  }

  /** @param {number} piece @param {number} square */
  #take(piece, square) {
    this.board[square] = EMPTY;
    this.material -= VALUES[piece];
    this.fingerprintA ^= PIECE_KEYS_A[(piece << 8) | square];
    this.fingerprintB ^= PIECE_KEYS_B[(piece << 8) | square];
  }

  /** @param {number} color @param {number} square */
  #rememberKing(color, square) {
    if (color === WHITE) this.whiteKing = square;
    else this.blackKing = square;
  }

  #passTurn() {
    this.turn = opponentOf(this.turn);
    this.fingerprintA ^= BLACK_TO_MOVE_A;
    this.fingerprintB ^= BLACK_TO_MOVE_B;
  }

  /** @param {number} rightsLeft */
  #forgetCastling(rightsLeft) {
    const castling = this.castling & rightsLeft;
    if (castling === this.castling) return;
    this.fingerprintA ^= CASTLING_KEYS_A[this.castling] ^ CASTLING_KEYS_A[castling];
    this.fingerprintB ^= CASTLING_KEYS_B[this.castling] ^ CASTLING_KEYS_B[castling];
    this.castling = castling;
  }

  #forgetEnPassant() {
    if (this.enPassant === NO_SQUARE) return;
    this.fingerprintA ^= EN_PASSANT_KEYS_A[this.enPassant];
    this.fingerprintB ^= EN_PASSANT_KEYS_B[this.enPassant];
    this.enPassant = NO_SQUARE;
  }

  /**
   * Opens a skipped square to en passant, but only if the side to move has a legal capture
   * there. Two positions that differ only in a capture nobody can make count as the same one.
   *
   * @param {number} square
   */
  #allowEnPassant(square) {
    for (const side of [-1, 1]) {
      const from = square - pawnStep(this.turn) + side;
      if (this.board[from] !== (PAWN | this.turn)) continue;
      this.enPassant = square;
      const isLegal = this.#isSafeToPlay(from | (square << 8));
      this.enPassant = NO_SQUARE;
      if (!isLegal) continue;
      this.enPassant = square;
      this.fingerprintA ^= EN_PASSANT_KEYS_A[square];
      this.fingerprintB ^= EN_PASSANT_KEYS_B[square];
      return;
    }
  }

  // ---- Attacks and checks ----

  /** @param {number} color */
  kingSquare(color) {
    return color === WHITE ? this.whiteKing : this.blackKing;
  }

  isInCheck() {
    return this.isAttacked(this.kingSquare(this.turn), opponentOf(this.turn));
  }

  /**
   * Looks outward from the square, the way each enemy piece would move to reach it.
   *
   * @param {number} square
   * @param {number} color The side doing the attacking.
   */
  isAttacked(square, color) {
    const { board } = this;
    const pawnRow = square - pawnStep(color);
    if (board[pawnRow - 1] === (PAWN | color) || board[pawnRow + 1] === (PAWN | color)) return true;
    for (let i = 0; i < 8; i++) {
      if (board[square + KNIGHT_JUMPS[i]] === (KNIGHT | color)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const step = ALL_DIRECTIONS[i];
      let from = square + step;
      if (board[from] === (KING | color)) return true;
      while (board[from] === EMPTY) from += step;
      if (slidesAlong(board[from], step, color)) return true;
    }
    return false;
  }

  /**
   * Whether the moving side's king is safe after a move. Most moves can be cleared without
   * playing them: a piece that is not pinned to its king cannot expose it.
   *
   * @param {number} move
   * @param {boolean} inCheck Whether the side to move is in check now.
   */
  isLegal(move, inCheck) {
    const from = fromSquare(move);
    const to = toSquare(move);
    const king = this.kingSquare(this.turn);
    if (inCheck || from === king || to === this.enPassant) return this.#isSafeToPlay(move);
    const line = lineBetween(king, from);
    return line === 0 || line === lineBetween(king, to) || !this.#isPinned(from, king, line);
  }

  /** @param {number} move */
  #isSafeToPlay(move) {
    const mover = this.turn;
    this.play(move);
    const isSafe = !this.isAttacked(this.kingSquare(mover), opponentOf(mover));
    this.undo();
    return isSafe;
  }

  /**
   * Whether the first piece on the king's line is this one, with an enemy slider behind it.
   *
   * @param {number} square
   * @param {number} king
   * @param {number} line
   */
  #isPinned(square, king, line) {
    const { board } = this;
    let next = king + line;
    while (board[next] === EMPTY) next += line;
    if (next !== square) return false;
    next += line;
    while (board[next] === EMPTY) next += line;
    return slidesAlong(board[next], line, opponentOf(this.turn));
  }

  // ---- Finding moves ----

  /** Every legal move. */
  legalMoves() {
    const list = new Int32Array(256);
    let count = this.listCaptures(list, 0);
    count = this.listQuietMoves(list, count);
    const inCheck = this.isInCheck();
    return Array.from(list.subarray(0, count))
      .filter((move) => this.isLegal(move, inCheck))
      .map((move) => move & MOVE_MASK);
  }

  /**
   * Adds every capture and promotion to the list and returns its new length. Like
   * `listQuietMoves`, it does not check whether the move leaves the king in check.
   *
   * @param {Int32Array} list
   * @param {number} count
   */
  listCaptures(list, count) {
    const { board, turn } = this;
    const enemy = opponentOf(turn);
    for (let i = 0; i < 64; i++) {
      const from = REAL_SQUARES[i];
      const piece = board[from];
      if (!(piece & turn)) continue;
      if (kindOf(piece) === PAWN) {
        count = this.#listPawnCaptures(list, count, from);
        continue;
      }
      const steps = STEPS[piece & 7];
      const slides = canSlide(piece);
      for (let j = 0; j < steps.length; j++) {
        let to = from + steps[j];
        if (slides) while (board[to] === EMPTY) to += steps[j];
        const victim = board[to];
        if (victim & enemy) list[count++] = from | (to << 8) | promise(victim, piece);
      }
    }
    return count;
  }

  /**
   * @param {Int32Array} list
   * @param {number} count
   * @param {number} from
   */
  #listPawnCaptures(list, count, from) {
    const { board, turn } = this;
    const ahead = from + pawnStep(turn);
    const promotes = isLastRow(ahead);
    for (let to = ahead - 1; to <= ahead + 1; to++) {
      const victim = board[to];
      const isPossible =
        to === ahead
          ? promotes && victim === EMPTY
          : victim & opponentOf(turn) || (to === this.enPassant && to !== NO_SQUARE);
      if (!isPossible) continue;
      const move = from | (to << 8);
      if (promotes) {
        for (const kind of PROMOTIONS) {
          list[count++] = move | (kind << 16) | promise(Math.max(kindOf(victim), kind), PAWN);
        }
      } else {
        list[count++] = move | promise(victim || PAWN, PAWN);
      }
    }
    return count;
  }

  /**
   * Adds every other move to the list and returns its new length.
   *
   * @param {Int32Array} list
   * @param {number} count
   */
  listQuietMoves(list, count) {
    for (let i = 0; i < 64; i++) {
      const from = REAL_SQUARES[i];
      if (this.board[from] & this.turn) count = this.#listQuietMovesFrom(list, count, from);
    }
    return this.castling === 0 ? count : this.#listCastling(list, count);
  }

  /**
   * Whether any move that captures nothing is legal. Castling needs no look: whenever it is
   * legal, so is moving the king one square that way.
   *
   * @param {Int32Array} list Scratch space.
   * @param {boolean} inCheck
   */
  hasLegalQuietMove(list, inCheck) {
    for (let i = 0; i < 64; i++) {
      const from = REAL_SQUARES[i];
      if (!(this.board[from] & this.turn)) continue;
      const count = this.#listQuietMovesFrom(list, 0, from);
      for (let j = 0; j < count; j++) if (this.isLegal(list[j], inCheck)) return true;
    }
    return false;
  }

  /**
   * @param {Int32Array} list
   * @param {number} count
   * @param {number} from
   */
  #listQuietMovesFrom(list, count, from) {
    const { board } = this;
    const piece = board[from];
    if (kindOf(piece) === PAWN) return this.#listPawnSteps(list, count, from);
    const steps = STEPS[piece & 7];
    const slides = canSlide(piece);
    for (let i = 0; i < steps.length; i++) {
      let to = from + steps[i];
      while (board[to] === EMPTY) {
        list[count++] = from | (to << 8);
        if (!slides) break;
        to += steps[i];
      }
    }
    return count;
  }

  /**
   * @param {Int32Array} list
   * @param {number} count
   * @param {number} from
   */
  #listPawnSteps(list, count, from) {
    const { board, turn } = this;
    const step = pawnStep(turn);
    const one = from + step;
    if (isLastRow(one) || board[one] !== EMPTY) return count;
    list[count++] = from | (one << 8);
    const two = one + step;
    const isOnFirstRow = rowOf(from) === (turn === WHITE ? 1 : 6);
    if (isOnFirstRow && board[two] === EMPTY) list[count++] = from | (two << 8);
    return count;
  }

  /**
   * The king may not castle out of, through, or into check. The last one is left to `isLegal`,
   * as for any other king move.
   *
   * @param {Int32Array} list
   * @param {number} count
   */
  #listCastling(list, count) {
    const { board, turn } = this;
    const rights = turn === WHITE ? this.castling : this.castling >> 2;
    if (!(rights & 3) || this.isInCheck()) return count;
    const king = this.kingSquare(turn);
    const enemy = opponentOf(turn);
    if (
      rights & WHITE_SHORT &&
      board[king + 1] === EMPTY &&
      board[king + 2] === EMPTY &&
      !this.isAttacked(king + 1, enemy)
    ) {
      list[count++] = king | ((king + 2) << 8);
    }
    if (
      rights & WHITE_LONG &&
      board[king - 1] === EMPTY &&
      board[king - 2] === EMPTY &&
      board[king - 3] === EMPTY &&
      !this.isAttacked(king - 1, enemy)
    ) {
      list[count++] = king | ((king - 2) << 8);
    }
    return count;
  }

  /**
   * How much material a move wins, counting both the captured piece and a promotion.
   *
   * @param {number} move
   */
  materialGain(move) {
    const { board } = this;
    const to = toSquare(move);
    const isEnPassant = to === this.enPassant && kindOf(board[fromSquare(move)]) === PAWN;
    const captured = isEnPassant ? WORTH[PAWN] : WORTH[kindOf(board[to])];
    const kind = promotionOf(move);
    return kind ? captured + WORTH[kind] - WORTH[PAWN] : captured;
  }

  // ---- Draws ----

  /** Whether this position has now been on the board three times. */
  isThreefoldRepetition() {
    // The same position can only return after an even number of moves with no capture or pawn
    // move among them.
    const earliest = Math.max(0, this.ply - this.halfmoveClock);
    let timesSeen = 1;
    for (let ply = this.ply - 4; ply >= earliest; ply -= 2) {
      if (
        this.#fingerprintA[ply] === this.fingerprintA &&
        this.#fingerprintB[ply] === this.fingerprintB &&
        ++timesSeen === 3
      ) {
        return true;
      }
    }
    return false;
  }

  /** Neither side can ever checkmate: bare kings, one minor piece, or bishops on one color. */
  isInsufficientMaterial() {
    let knights = 0;
    let lightBishops = 0;
    let darkBishops = 0;
    for (const square of REAL_SQUARES) {
      const kind = kindOf(this.board[square]);
      if (kind === PAWN || kind === ROOK || kind === QUEEN) return false;
      if (kind === KNIGHT) knights++;
      if (kind === BISHOP && isLightSquare(square)) lightBishops++;
      if (kind === BISHOP && !isLightSquare(square)) darkBishops++;
    }
    if (knights > 0) return knights + lightBishops + darkBishops === 1;
    return lightBishops === 0 || darkBishops === 0;
  }
}

/** @param {number} color */
const pawnStep = (color) => (color === WHITE ? UP : -UP);

/** @param {number} square Pawns only ever reach the last row in their own direction. */
const isLastRow = (square) => rowOf(square) === 0 || rowOf(square) === 7;

/** @param {number} square */
export const isLightSquare = (square) => ((columnOf(square) + rowOf(square)) & 1) === 1;

/** @param {string} letter */
function pieceFromLetter(letter) {
  const kind = KIND_LETTERS.indexOf(letter.toLowerCase());
  return kind | (letter === letter.toLowerCase() ? BLACK : WHITE);
}

/** @param {number} piece */
export function letterOf(piece) {
  const letter = KIND_LETTERS.charAt(kindOf(piece));
  return piece & WHITE ? letter.toUpperCase() : letter;
}

/** @param {number} piece */
function canSlide(piece) {
  const kind = piece & 7;
  return kind === BISHOP || kind === ROOK || kind === QUEEN;
}

/**
 * Whether a piece is a slider of this color that moves along this step.
 *
 * @param {number} piece
 * @param {number} step
 * @param {number} color
 */
function slidesAlong(piece, step, color) {
  const isStraight = step === 1 || step === -1 || step === UP || step === -UP;
  return piece === (QUEEN | color) || piece === ((isStraight ? ROOK : BISHOP) | color);
}

/**
 * Where the rook goes from and to when the king castles.
 *
 * @param {number} kingFrom
 * @param {number} kingTo
 */
export function castlingRookSquares(kingFrom, kingTo) {
  return kingTo > kingFrom ? [kingFrom + 3, kingFrom + 1] : [kingFrom - 4, kingFrom - 1];
}
