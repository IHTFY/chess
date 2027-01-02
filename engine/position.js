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
 * @param {number} gainRank Kind of captured piece, promoted piece, or both combined.
 * @param {number} attackerKind Kind of the moving piece.
 */
const promise = (gainRank, attackerKind) => (gainRank * 8 + EDGE - attackerKind) << PROMISE_SHIFT;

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

// ---- Lines and attacks ----
// LINE[to - from + 119] is the step that walks from one square to the other in a straight or
// diagonal line, or 0 if no line joins them. ATTACK_MASK[to - from + 119] holds a bit for each
// non-pawn piece kind that could attack `to` from `from` on an empty board.

const LINE = new Int8Array(239);
const ATTACK_MASK = new Uint8Array(239);
for (const step of KNIGHT_JUMPS) ATTACK_MASK[step + 119] |= 1 << KNIGHT;
for (const step of DIAGONALS) {
  ATTACK_MASK[step + 119] |= (1 << KING) | (1 << BISHOP) | (1 << QUEEN);
  LINE[step + 119] = step;
  for (let distance = 2; distance < 8; distance++) {
    LINE[step * distance + 119] = step;
    ATTACK_MASK[step * distance + 119] |= (1 << BISHOP) | (1 << QUEEN);
  }
}
for (const step of STRAIGHTS) {
  ATTACK_MASK[step + 119] |= (1 << KING) | (1 << ROOK) | (1 << QUEEN);
  LINE[step + 119] = step;
  for (let distance = 2; distance < 8; distance++) {
    LINE[step * distance + 119] = step;
    ATTACK_MASK[step * distance + 119] |= (1 << ROOK) | (1 << QUEEN);
  }
}

/** @param {number} from @param {number} to */
const lineBetween = (from, to) => LINE[to - from + 119];

// ---- Fingerprints ----
// Every position gets a 64-bit fingerprint (two 32-bit numbers), so repeated positions can be
// found by comparing numbers. Each piece on each square has a random number, and the
// fingerprint is all of them combined with XOR. Moving a piece only has to XOR its old number
// out and its new number in.

const PIECE_KEYS_A = randomNumbers(16 * 128, 1);
const PIECE_KEYS_B = randomNumbers(16 * 128, 2);
const CASTLING_KEYS_A = randomNumbers(16, 3);
const CASTLING_KEYS_B = randomNumbers(16, 4);
const EN_PASSANT_KEYS_A = randomNumbers(BOARD_SIZE, 5);
const EN_PASSANT_KEYS_B = randomNumbers(BOARD_SIZE, 6);
const [BLACK_TO_MOVE_A, BLACK_TO_MOVE_B] = randomNumbers(2, 7);

/** @param {number} piece @param {number} square */
const pieceKey = (piece, square) => ((piece & 15) << 7) | (square - 36);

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
const WORTH = VALUES.subarray(WHITE, WHITE + 8);
const PROMOTION_GAIN = WORTH[QUEEN] - WORTH[PAWN];
/** Maximum material a single legal move can win (capturing a queen and promoting to a queen). */
export const MAX_MOVE_GAIN = WORTH[QUEEN] + PROMOTION_GAIN;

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

  /** Live squares held by each side, split into pieces and pawns, with each square's list index. */
  #whitePieces = new Uint8Array(64);
  #whitePieceCount = 0;
  #whitePawns = new Uint8Array(64);
  #whitePawnCount = 0;
  #blackPieces = new Uint8Array(64);
  #blackPieceCount = 0;
  #blackPawns = new Uint8Array(64);
  #blackPawnCount = 0;
  #pieceIndex = new Int8Array(BOARD_SIZE).fill(-1);
  #majorsAndPawns = 0;
  #knights = 0;
  #lightBishops = 0;
  #darkBishops = 0;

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
    const kind = kindOf(piece);
    const isPawn = kind === PAWN;
    const promotion = promotionOf(move);
    const placed = promotion ? promotion | turn : piece;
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

    let fpA = this.fingerprintA;
    let fpB = this.fingerprintB;

    if (victim !== EMPTY) {
      board[victimSquare] = EMPTY;
      this.material -= VALUES[victim];
      const victimKey = pieceKey(victim, victimSquare);
      fpA ^= PIECE_KEYS_A[victimKey];
      fpB ^= PIECE_KEYS_B[victimKey];
      this.#removeFromLists(victim, victimSquare);
      this.#countMaterialKind(kindOf(victim), victimSquare, -1);
    }

    board[from] = EMPTY;
    board[to] = placed;
    const fromKey = pieceKey(piece, from);
    const toKey = pieceKey(placed, to);
    fpA ^= PIECE_KEYS_A[fromKey] ^ PIECE_KEYS_A[toKey];
    fpB ^= PIECE_KEYS_B[fromKey] ^ PIECE_KEYS_B[toKey];

    if (promotion) {
      this.#removeFromLists(piece, from);
      this.#addToLists(placed, to);
      this.material += VALUES[placed] - VALUES[piece];
      this.#majorsAndPawns--;
      this.#countMaterialKind(promotion, to, 1);
    } else {
      this.#moveInLists(turn, isPawn, from, to);
      if (kind === KING) {
        this.#rememberKing(turn, to);
        if (Math.abs(to - from) === 2) {
          const rook = ROOK | turn;
          const rookFrom = to > from ? from + 3 : from - 4;
          const rookTo = to > from ? from + 1 : from - 1;
          board[rookFrom] = EMPTY;
          board[rookTo] = rook;
          const rfKey = pieceKey(rook, rookFrom);
          const rtKey = pieceKey(rook, rookTo);
          fpA ^= PIECE_KEYS_A[rfKey] ^ PIECE_KEYS_A[rtKey];
          fpB ^= PIECE_KEYS_B[rfKey] ^ PIECE_KEYS_B[rtKey];
          this.#moveInLists(turn, false, rookFrom, rookTo);
        }
      }
    }

    const nextCastling = this.castling & RIGHTS_LEFT[from] & RIGHTS_LEFT[to];
    if (nextCastling !== this.castling) {
      fpA ^= CASTLING_KEYS_A[this.castling] ^ CASTLING_KEYS_A[nextCastling];
      fpB ^= CASTLING_KEYS_B[this.castling] ^ CASTLING_KEYS_B[nextCastling];
      this.castling = nextCastling;
    }

    if (this.enPassant !== NO_SQUARE) {
      fpA ^= EN_PASSANT_KEYS_A[this.enPassant];
      fpB ^= EN_PASSANT_KEYS_B[this.enPassant];
      this.enPassant = NO_SQUARE;
    }

    this.turn = opponentOf(turn);
    this.fingerprintA = fpA ^ BLACK_TO_MOVE_A;
    this.fingerprintB = fpB ^ BLACK_TO_MOVE_B;
    this.halfmoveClock = isPawn || victim !== EMPTY ? 0 : this.halfmoveClock + 1;

    if (isPawn && Math.abs(to - from) === 2 * UP) this.#allowEnPassant((from + to) >> 1);
  }

  undo() {
    const { board } = this;
    const ply = --this.ply;
    const move = this.#moves[ply];
    const from = fromSquare(move);
    const to = toSquare(move);
    const victim = this.#captured[ply];
    const promotion = promotionOf(move);

    const turn = opponentOf(this.turn);
    this.turn = turn;
    this.castling = this.#castling[ply];
    this.enPassant = this.#enPassant[ply];
    this.halfmoveClock = this.#halfmoveClock[ply];
    this.material = this.#material[ply];
    this.fingerprintA = this.#fingerprintA[ply];
    this.fingerprintB = this.#fingerprintB[ply];

    const piece = promotion ? PAWN | turn : board[to];
    board[to] = EMPTY;
    board[from] = piece;

    if (promotion) {
      this.#removeFromLists(promotion | turn, to);
      this.#addToLists(piece, from);
      this.#majorsAndPawns++;
      this.#countMaterialKind(promotion, to, -1);
    } else {
      this.#moveInLists(turn, kindOf(piece) === PAWN, to, from);
    }

    if (victim !== EMPTY) {
      const isEnPassant = kindOf(piece) === PAWN && to === this.enPassant;
      const victimSquare = isEnPassant ? to - pawnStep(turn) : to;
      board[victimSquare] = victim;
      this.#addToLists(victim, victimSquare);
      this.#countMaterialKind(kindOf(victim), victimSquare, 1);
    }

    if (kindOf(piece) !== KING) return;
    this.#rememberKing(turn, from);
    if (Math.abs(to - from) === 2) {
      const rookFrom = to > from ? from + 3 : from - 4;
      const rookTo = to > from ? from + 1 : from - 1;
      board[rookTo] = EMPTY;
      board[rookFrom] = ROOK | turn;
      this.#moveInLists(turn, false, rookTo, rookFrom);
    }
  }

  /** @param {number} piece @param {number} square */
  #put(piece, square) {
    this.board[square] = piece;
    this.material += VALUES[piece];
    const key = pieceKey(piece, square);
    this.fingerprintA ^= PIECE_KEYS_A[key];
    this.fingerprintB ^= PIECE_KEYS_B[key];
    this.#addToLists(piece, square);
    this.#countMaterialKind(kindOf(piece), square, 1);
    if (kindOf(piece) === KING) this.#rememberKing(piece & (WHITE | BLACK), square);
  }

  /** @param {number} piece @param {number} square */
  #addToLists(piece, square) {
    if (piece & WHITE) {
      if (kindOf(piece) === PAWN) {
        const index = this.#whitePawnCount++;
        this.#whitePawns[index] = square;
        this.#pieceIndex[square] = index;
      } else {
        const index = this.#whitePieceCount++;
        this.#whitePieces[index] = square;
        this.#pieceIndex[square] = index;
      }
    } else if (kindOf(piece) === PAWN) {
      const index = this.#blackPawnCount++;
      this.#blackPawns[index] = square;
      this.#pieceIndex[square] = index;
    } else {
      const index = this.#blackPieceCount++;
      this.#blackPieces[index] = square;
      this.#pieceIndex[square] = index;
    }
  }

  /** @param {number} piece @param {number} square */
  #removeFromLists(piece, square) {
    const index = this.#pieceIndex[square];
    if (piece & WHITE) {
      if (kindOf(piece) === PAWN) {
        const last = this.#whitePawns[--this.#whitePawnCount];
        this.#whitePawns[index] = last;
        this.#pieceIndex[last] = index;
      } else {
        const last = this.#whitePieces[--this.#whitePieceCount];
        this.#whitePieces[index] = last;
        this.#pieceIndex[last] = index;
      }
    } else if (kindOf(piece) === PAWN) {
      const last = this.#blackPawns[--this.#blackPawnCount];
      this.#blackPawns[index] = last;
      this.#pieceIndex[last] = index;
    } else {
      const last = this.#blackPieces[--this.#blackPieceCount];
      this.#blackPieces[index] = last;
      this.#pieceIndex[last] = index;
    }
  }

  /** @param {number} color @param {boolean} isPawn @param {number} from @param {number} to */
  #moveInLists(color, isPawn, from, to) {
    const index = this.#pieceIndex[from];
    if (color === WHITE) {
      if (isPawn) this.#whitePawns[index] = to;
      else this.#whitePieces[index] = to;
    } else if (isPawn) {
      this.#blackPawns[index] = to;
    } else {
      this.#blackPieces[index] = to;
    }
    this.#pieceIndex[to] = index;
  }

  /** @param {number} kind @param {number} square @param {number} delta */
  #countMaterialKind(kind, square, delta) {
    if (kind === PAWN || kind === ROOK || kind === QUEEN) this.#majorsAndPawns += delta;
    else if (kind === KNIGHT) this.#knights += delta;
    else if (kind === BISHOP) {
      if (isLightSquare(square)) this.#lightBishops += delta;
      else this.#darkBishops += delta;
    }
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

  /**
   * Opens a skipped square to en passant, but only if the side to move has a legal capture
   * there. Two positions that differ only in a capture nobody can make count as the same one.
   *
   * @param {number} square
   */
  #allowEnPassant(square) {
    const { board, turn } = this;
    const pawn = PAWN | turn;
    const row = square - pawnStep(turn);
    const left = row - 1;
    if (board[left] === pawn) {
      this.enPassant = square;
      const isLegal = this.#isSafeToPlay(left | (square << 8));
      this.enPassant = NO_SQUARE;
      if (isLegal) {
        this.enPassant = square;
        this.fingerprintA ^= EN_PASSANT_KEYS_A[square];
        this.fingerprintB ^= EN_PASSANT_KEYS_B[square];
        return;
      }
    }
    const right = row + 1;
    if (board[right] === pawn) {
      this.enPassant = square;
      const isLegal = this.#isSafeToPlay(right | (square << 8));
      this.enPassant = NO_SQUARE;
      if (isLegal) {
        this.enPassant = square;
        this.fingerprintA ^= EN_PASSANT_KEYS_A[square];
        this.fingerprintB ^= EN_PASSANT_KEYS_B[square];
      }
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
   * Checks the two pawn squares, then each piece on the attacking side against the attack table.
   * Only when a slider lines up with the target does it walk the line between them.
   *
   * @param {number} square
   * @param {number} color The side doing the attacking.
   */
  isAttacked(square, color) {
    const { board } = this;
    const pawnRow = square - pawnStep(color);
    if (board[pawnRow - 1] === (PAWN | color) || board[pawnRow + 1] === (PAWN | color)) return true;

    const pieces = color === WHITE ? this.#whitePieces : this.#blackPieces;
    const count = color === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    for (let i = 0; i < count; i++) {
      const from = pieces[i];
      const offset = square - from + 119;
      const mask = ATTACK_MASK[offset];
      if (mask === 0) continue;
      // `#isSafeToPlay` moves pieces on `board` without editing piece lists, so verify ownership.
      const piece = board[from];
      if (!(piece & color)) continue;
      const kind = kindOf(piece);
      if (!(mask & (1 << kind))) continue;
      if (kind === KNIGHT || kind === KING) return true;
      const step = LINE[offset];
      let next = from + step;
      while (next !== square && board[next] === EMPTY) next += step;
      if (next === square) return true;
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
    if (inCheck || from === king || (to === this.enPassant && kindOf(this.board[from]) === PAWN)) {
      return this.#isSafeToPlay(move);
    }
    const line = lineBetween(king, from);
    return line === 0 || line === lineBetween(king, to) || !this.#isPinned(from, king, line);
  }

  /**
   * Temporarily shifts the two or three squares a move touches and tests king safety, without
   * updating piece lists, hashes, material, or history.
   *
   * @param {number} move
   */
  #isSafeToPlay(move) {
    const { board, turn } = this;
    const enemy = opponentOf(turn);
    const from = fromSquare(move);
    const to = toSquare(move);
    const piece = board[from];
    const captured = board[to];
    const isEnPassant = to === this.enPassant && kindOf(piece) === PAWN;
    const victimSquare = isEnPassant ? to - pawnStep(turn) : 0;
    const enPassantVictim = isEnPassant ? board[victimSquare] : EMPTY;

    board[from] = EMPTY;
    board[to] = piece;
    if (isEnPassant) board[victimSquare] = EMPTY;

    const king = this.kingSquare(turn);
    const isSafe = !this.isAttacked(from === king ? to : king, enemy);

    board[from] = piece;
    board[to] = captured;
    if (isEnPassant) board[victimSquare] = enPassantVictim;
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
    const inCheck = this.isInCheck();
    let count = this.listCaptures(list, 0);
    count = this.listQuietMoves(list, count, inCheck);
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
    const pawns = turn === WHITE ? this.#whitePawns : this.#blackPawns;
    const pawnCount = turn === WHITE ? this.#whitePawnCount : this.#blackPawnCount;
    for (let i = 0; i < pawnCount; i++) count = this.#listPawnCaptures(list, count, pawns[i]);

    const pieces = turn === WHITE ? this.#whitePieces : this.#blackPieces;
    const pieceCount = turn === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    for (let i = 0; i < pieceCount; i++) {
      const from = pieces[i];
      const piece = board[from];
      const kind = kindOf(piece);
      const steps = STEPS[kind];
      if (canSlide(piece)) {
        for (let j = 0; j < steps.length; j++) {
          const dir = steps[j];
          let to = from + dir;
          while (board[to] === EMPTY) to += dir;
          const victim = board[to];
          if (victim & enemy) list[count++] = from | (to << 8) | promise(kindOf(victim), kind);
        }
      } else {
        for (let j = 0; j < steps.length; j++) {
          const to = from + steps[j];
          const victim = board[to];
          if (victim & enemy) list[count++] = from | (to << 8) | promise(kindOf(victim), kind);
        }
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
    const enemy = opponentOf(turn);
    const ahead = from + pawnStep(turn);
    const left = ahead - 1;
    const right = ahead + 1;
    if (isLastRow(ahead)) {
      const leftVictim = board[left];
      if (leftVictim & enemy) {
        const move = from | (left << 8);
        const victimKind = kindOf(leftVictim);
        for (let k = 0; k < 4; k++) {
          const kind = PROMOTIONS[k];
          list[count++] = move | (kind << 16) | promise(victimKind + kind, PAWN);
        }
      }
      const rightVictim = board[right];
      if (rightVictim & enemy) {
        const move = from | (right << 8);
        const victimKind = kindOf(rightVictim);
        for (let k = 0; k < 4; k++) {
          const kind = PROMOTIONS[k];
          list[count++] = move | (kind << 16) | promise(victimKind + kind, PAWN);
        }
      }
      if (board[ahead] === EMPTY) {
        const move = from | (ahead << 8);
        for (let k = 0; k < 4; k++) {
          const kind = PROMOTIONS[k];
          list[count++] = move | (kind << 16) | promise(kind, PAWN);
        }
      }
      return count;
    }
    const leftVictim = board[left];
    if (leftVictim & enemy) {
      list[count++] = from | (left << 8) | promise(kindOf(leftVictim), PAWN);
    } else if (left === this.enPassant) {
      list[count++] = from | (left << 8) | promise(PAWN, PAWN);
    }
    const rightVictim = board[right];
    if (rightVictim & enemy) {
      list[count++] = from | (right << 8) | promise(kindOf(rightVictim), PAWN);
    } else if (right === this.enPassant) {
      list[count++] = from | (right << 8) | promise(PAWN, PAWN);
    }
    return count;
  }

  /**
   * Adds every other move to the list and returns its new length.
   *
   * @param {Int32Array} list
   * @param {number} count
   * @param {boolean} [inCheck]
   */
  listQuietMoves(list, count, inCheck) {
    const { board, turn } = this;
    const pieces = turn === WHITE ? this.#whitePieces : this.#blackPieces;
    const pieceCount = turn === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    for (let i = 0; i < pieceCount; i++) {
      const from = pieces[i];
      const piece = board[from];
      const steps = STEPS[kindOf(piece)];
      if (canSlide(piece)) {
        for (let j = 0; j < steps.length; j++) {
          const dir = steps[j];
          let to = from + dir;
          while (board[to] === EMPTY) {
            list[count++] = from | (to << 8);
            to += dir;
          }
        }
      } else {
        for (let j = 0; j < steps.length; j++) {
          const to = from + steps[j];
          if (board[to] === EMPTY) list[count++] = from | (to << 8);
        }
      }
    }
    const pawns = turn === WHITE ? this.#whitePawns : this.#blackPawns;
    const pawnCount = turn === WHITE ? this.#whitePawnCount : this.#blackPawnCount;
    const step = pawnStep(turn);
    const firstRow = turn === WHITE ? 1 : 6;
    for (let i = 0; i < pawnCount; i++) {
      const from = pawns[i];
      const one = from + step;
      if (isLastRow(one) || board[one] !== EMPTY) continue;
      list[count++] = from | (one << 8);
      const two = one + step;
      if (rowOf(from) === firstRow && board[two] === EMPTY) list[count++] = from | (two << 8);
    }
    if (this.castling === 0 || inCheck) return count;
    return inCheck === false || !this.isInCheck() ? this.#listCastling(list, count) : count;
  }

  /**
   * Whether any move that captures nothing is legal. Castling needs no look: whenever it is
   * legal, so is moving the king one square that way.
   *
   * @param {boolean} inCheck
   */
  hasLegalQuietMove(inCheck) {
    const { board, turn } = this;
    const pawns = turn === WHITE ? this.#whitePawns : this.#blackPawns;
    const pawnCount = turn === WHITE ? this.#whitePawnCount : this.#blackPawnCount;
    const step = pawnStep(turn);
    const firstRow = turn === WHITE ? 1 : 6;
    for (let i = 0; i < pawnCount; i++) {
      const from = pawns[i];
      const one = from + step;
      if (isLastRow(one) || board[one] !== EMPTY) continue;
      if (this.isLegal(from | (one << 8), inCheck)) return true;
      const two = one + step;
      if (
        rowOf(from) === firstRow &&
        board[two] === EMPTY &&
        this.isLegal(from | (two << 8), inCheck)
      ) {
        return true;
      }
    }
    const pieces = turn === WHITE ? this.#whitePieces : this.#blackPieces;
    const pieceCount = turn === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    for (let i = 0; i < pieceCount; i++) {
      const from = pieces[i];
      const piece = board[from];
      const steps = STEPS[kindOf(piece)];
      if (canSlide(piece)) {
        for (let j = 0; j < steps.length; j++) {
          const dir = steps[j];
          let to = from + dir;
          while (board[to] === EMPTY) {
            if (this.isLegal(from | (to << 8), inCheck)) return true;
            to += dir;
          }
        }
      } else {
        for (let j = 0; j < steps.length; j++) {
          const to = from + steps[j];
          if (board[to] === EMPTY && this.isLegal(from | (to << 8), inCheck)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Highest material gain from any legal capture or queen promotion above `minGain`, stopping
   * once a move reaches `cutoffGain`. Queen promotion maximizes gain and shares legality with
   * every other promotion, so underpromotions need no look.
   *
   * @param {number} minGain
   * @param {number} cutoffGain
   * @param {boolean | null} inCheck Pass null to defer `isInCheck()` until a move beats `minGain`.
   */
  bestCaptureGain(minGain, cutoffGain, inCheck) {
    const { board, turn } = this;
    const enemy = opponentOf(turn);
    const myPawns = turn === WHITE ? this.#whitePawns : this.#blackPawns;
    const myPawnCount = turn === WHITE ? this.#whitePawnCount : this.#blackPawnCount;
    const myPieces = turn === WHITE ? this.#whitePieces : this.#blackPieces;
    const myPieceCount = turn === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    const step = pawnStep(turn);
    const promoRow = turn === WHITE ? 6 : 1;
    const queenWorth = WORTH[QUEEN];
    const allowPawnVictim = minGain < WORTH[PAWN];
    let bestGain = minGain;
    let checked = inCheck;

    // 1. Pawns: seventh-rank promotions always count; normal captures only while minGain < pawn.
    for (let i = 0; i < myPawnCount; i++) {
      const from = myPawns[i];
      const ahead = from + step;
      const left = ahead - 1;
      const right = ahead + 1;
      if (rowOf(from) === promoRow) {
        const leftVictim = board[left];
        if (leftVictim & enemy) {
          const gain = WORTH[kindOf(leftVictim)] + PROMOTION_GAIN;
          if (gain > bestGain) {
            if (checked === null) checked = this.isInCheck();
            if (this.isLegal(from | (left << 8) | (QUEEN << 16), checked)) {
              bestGain = gain;
              if (bestGain >= cutoffGain) return bestGain;
            }
          }
        }
        const rightVictim = board[right];
        if (rightVictim & enemy) {
          const gain = WORTH[kindOf(rightVictim)] + PROMOTION_GAIN;
          if (gain > bestGain) {
            if (checked === null) checked = this.isInCheck();
            if (this.isLegal(from | (right << 8) | (QUEEN << 16), checked)) {
              bestGain = gain;
              if (bestGain >= cutoffGain) return bestGain;
            }
          }
        }
        if (board[ahead] === EMPTY && PROMOTION_GAIN > bestGain) {
          if (checked === null) checked = this.isInCheck();
          if (this.isLegal(from | (ahead << 8) | (QUEEN << 16), checked)) {
            bestGain = PROMOTION_GAIN;
            if (bestGain >= cutoffGain) return bestGain;
          }
        }
      } else if (allowPawnVictim && bestGain < queenWorth) {
        const leftVictim = board[left];
        if (leftVictim & enemy) {
          const gain = WORTH[kindOf(leftVictim)];
          if (gain > bestGain) {
            if (checked === null) checked = this.isInCheck();
            if (this.isLegal(from | (left << 8), checked)) {
              bestGain = gain;
              if (bestGain >= cutoffGain) return bestGain;
            }
          }
        } else if (left === this.enPassant && WORTH[PAWN] > bestGain) {
          if (checked === null) checked = this.isInCheck();
          if (this.isLegal(from | (left << 8), checked)) {
            bestGain = WORTH[PAWN];
            if (bestGain >= cutoffGain) return bestGain;
          }
        }
        const rightVictim = board[right];
        if (rightVictim & enemy) {
          const gain = WORTH[kindOf(rightVictim)];
          if (gain > bestGain) {
            if (checked === null) checked = this.isInCheck();
            if (this.isLegal(from | (right << 8), checked)) {
              bestGain = gain;
              if (bestGain >= cutoffGain) return bestGain;
            }
          }
        } else if (right === this.enPassant && WORTH[PAWN] > bestGain) {
          if (checked === null) checked = this.isInCheck();
          if (this.isLegal(from | (right << 8), checked)) {
            bestGain = WORTH[PAWN];
            if (bestGain >= cutoffGain) return bestGain;
          }
        }
      }
    }

    if (bestGain >= queenWorth) return bestGain;

    // 2a. If pawn captures still qualify, walk each friendly piece's moves directly.
    if (bestGain < WORTH[PAWN]) {
      for (let i = 0; i < myPieceCount; i++) {
        const from = myPieces[i];
        const piece = board[from];
        const steps = STEPS[kindOf(piece)];
        if (canSlide(piece)) {
          for (let j = 0; j < steps.length; j++) {
            const dir = steps[j];
            let to = from + dir;
            while (board[to] === EMPTY) to += dir;
            const victim = board[to];
            if (victim & enemy) {
              const gain = WORTH[kindOf(victim)];
              if (gain > bestGain) {
                if (checked === null) checked = this.isInCheck();
                if (this.isLegal(from | (to << 8), checked)) {
                  bestGain = gain;
                  if (bestGain >= cutoffGain) return bestGain;
                }
              }
            }
          }
        } else {
          for (let j = 0; j < steps.length; j++) {
            const to = from + steps[j];
            const victim = board[to];
            if (victim & enemy) {
              const gain = WORTH[kindOf(victim)];
              if (gain > bestGain) {
                if (checked === null) checked = this.isInCheck();
                if (this.isLegal(from | (to << 8), checked)) {
                  bestGain = gain;
                  if (bestGain >= cutoffGain) return bestGain;
                }
              }
            }
          }
        }
      }
      return bestGain;
    }

    // 2b. Only non-pawn enemy pieces worth more than `bestGain` can improve on it.
    const enemyPieces = enemy === WHITE ? this.#whitePieces : this.#blackPieces;
    const enemyPieceCount = enemy === WHITE ? this.#whitePieceCount : this.#blackPieceCount;
    const myPawn = PAWN | turn;
    for (let i = 0; i < enemyPieceCount; i++) {
      const to = enemyPieces[i];
      const victimKind = kindOf(board[to]);
      if (victimKind === KING) continue;
      const gain = WORTH[victimKind];
      if (gain <= bestGain) continue;
      let captured = false;
      if (!allowPawnVictim && !isLastRow(to)) {
        const pawnRow = to - step;
        if (board[pawnRow - 1] === myPawn) {
          if (checked === null) checked = this.isInCheck();
          captured = this.isLegal((pawnRow - 1) | (to << 8), checked);
        }
        if (!captured && board[pawnRow + 1] === myPawn) {
          if (checked === null) checked = this.isInCheck();
          captured = this.isLegal((pawnRow + 1) | (to << 8), checked);
        }
      }
      if (!captured) {
        for (let j = 0; j < myPieceCount; j++) {
          const from = myPieces[j];
          const offset = to - from + 119;
          const mask = ATTACK_MASK[offset];
          if (mask === 0) continue;
          const kind = kindOf(board[from]);
          if (!(mask & (1 << kind))) continue;
          if (kind !== KNIGHT && kind !== KING) {
            const dir = LINE[offset];
            let next = from + dir;
            while (next !== to && board[next] === EMPTY) next += dir;
            if (next !== to) continue;
          }
          if (checked === null) checked = this.isInCheck();
          if (this.isLegal(from | (to << 8), checked)) {
            captured = true;
            break;
          }
        }
      }
      if (captured) {
        bestGain = gain;
        if (bestGain >= cutoffGain) return bestGain;
      }
    }
    return bestGain;
  }

  /** @param {boolean} inCheck */
  hasAnyLegalMove(inCheck) {
    return this.hasLegalQuietMove(inCheck) || this.bestCaptureGain(0, 1, inCheck) > 0;
  }

  /**
   * Whether a legal quiet move (no capture or promotion) puts the opponent's king in check,
   * tested without playing the move on the board.
   *
   * @param {number} move
   */
  givesQuietCheck(move) {
    const { board, turn } = this;
    const enemyKing = this.kingSquare(opponentOf(turn));
    const from = fromSquare(move);
    const to = toSquare(move);
    const piece = board[from];
    const kind = kindOf(piece);

    // 1. Direct check from the landing square.
    if (kind === PAWN) {
      const ahead = to + pawnStep(turn);
      if (ahead - 1 === enemyKing || ahead + 1 === enemyKing) return true;
    } else if (kind !== KING) {
      const offset = enemyKing - to + 119;
      if (ATTACK_MASK[offset] & (1 << kind)) {
        if (kind === KNIGHT) return true;
        const dir = LINE[offset];
        let next = to + dir;
        while (next !== enemyKing && (board[next] === EMPTY || next === from)) next += dir;
        if (next === enemyKing) return true;
      }
    } else if (Math.abs(to - from) === 2) {
      // Castling can give check with the rook on its new square.
      const rookTo = to > from ? from + 1 : from - 1;
      const offset = enemyKing - rookTo + 119;
      if (ATTACK_MASK[offset] & (1 << ROOK)) {
        const dir = LINE[offset];
        let next = rookTo + dir;
        while (next !== enemyKing && (board[next] === EMPTY || next === from)) next += dir;
        if (next === enemyKing) return true;
      }
    }

    // 2. Discovered check through the vacated square.
    const discDir = lineBetween(enemyKing, from);
    if (discDir !== 0 && discDir !== lineBetween(enemyKing, to)) {
      let next = enemyKing + discDir;
      while (board[next] === EMPTY || next === from) next += discDir;
      if (slidesAlong(board[next], discDir, turn)) return true;
    }
    return false;
  }

  /**
   * The king may not castle out of, through, or into check. The caller has already confirmed
   * the side to move is not in check; moving into check is left to `isLegal`.
   *
   * @param {Int32Array} list
   * @param {number} count
   */
  #listCastling(list, count) {
    const { board, turn } = this;
    const rights = turn === WHITE ? this.castling : this.castling >> 2;
    if (!(rights & 3)) return count;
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

  // ---- Draws ----

  /** Whether this position has now been on the board three times. */
  isThreefoldRepetition() {
    // Returning twice takes at least 8 plies with no capture or pawn move among them.
    if (this.halfmoveClock < 8 || this.ply < 8) return false;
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
    if (this.#majorsAndPawns > 0) return false;
    if (this.#knights > 0) return this.#knights + this.#lightBishops + this.#darkBishops === 1;
    return this.#lightBishops === 0 || this.#darkBishops === 0;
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
