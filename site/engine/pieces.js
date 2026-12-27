// A piece is a small number: its kind in the low three bits, plus a bit for its color.

export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
/** What the squares around the board hold. It has no color, so nobody can move or capture it. */
export const EDGE = 7;

export const WHITE = 8;
export const BLACK = 16;

/** @param {number} piece */
export const kindOf = (piece) => piece & 7;

/** @param {number} color */
export const opponentOf = (color) => color ^ (WHITE | BLACK);
