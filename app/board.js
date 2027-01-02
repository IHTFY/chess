// The board on screen: 64 buttons with the pieces floating above them, moved by tapping,
// dragging, or the keyboard.
//
// The board knows no rules. It asks `movesFrom` where a piece may go, reports the chosen move
// through `onMove`, and draws whatever position it is shown.

import { BISHOP, BLACK, EMPTY, KNIGHT, QUEEN, ROOK, WHITE } from '../engine/pieces.js';
import {
  columnOf,
  fromSquare,
  isLightSquare,
  letterOf,
  promotionOf,
  rowOf,
  squareAt,
  squareName,
  toSquare,
} from '../engine/position.js';
import { kindName } from './notation.js';

/** @typedef {import('../engine/position.js').Position} Position */
/** @typedef {{ piece: number, square: number, image: HTMLImageElement }} Piece */
/**
 * @typedef {object} Drag
 * @property {Piece} piece
 * @property {number} startX
 * @property {number} startY
 * @property {DOMRect} rect
 * @property {boolean} isTouch
 * @property {boolean} hasMoved
 * @property {boolean} wasSelected
 * @property {number} dropSquare
 */

/** How far a finger may wander during a tap before it counts as a drag. */
const DRAG_START = 6;
/** A captured piece stays until the other one arrives. The timing is in style.css. */
const FADE_TIME = 300;
const NO_SQUARE = 0;

const PROMOTION_KINDS = [QUEEN, KNIGHT, ROOK, BISHOP];
/** @type {Record<string, [number, number] | undefined>} */
const ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

export class Board {
  #element;
  #movesFrom;
  #onMove;
  /** @type {HTMLButtonElement[]} In reading order, from the top left. */
  #buttons;
  /** @type {Piece[]} */
  #pieces = [];
  #isFlipped = false;
  /** @type {boolean | null} */
  #labelsFlipped = null;
  #selected = NO_SQUARE;
  /** @type {Drag | null} */
  #drag = null;
  /** @type {HTMLButtonElement | null} */
  #dropButton = null;
  /** @type {HTMLElement | null} */
  #picker = null;
  /** Whether the press now under way was dealt with when it began, so its click means nothing. */
  #isPressHandled = false;
  #topLayer = 1;
  /** @param {PointerEvent} event */
  #onDocumentPress = (event) => {
    if (!this.#picker || this.#element.contains(/** @type {Node} */ (event.target))) return;
    this.#cancelPromotion(false);
  };
  #onWindowResize = () => this.#cancelDrag();

  /**
   * @param {HTMLElement} element
   * @param {object} options
   * @param {(square: number) => number[]} options.movesFrom The moves this piece may play now.
   * @param {(move: number) => void} options.onMove
   */
  constructor(element, { movesFrom, onMove }) {
    this.#element = element;
    this.#movesFrom = movesFrom;
    this.#onMove = onMove;
    this.#buttons = Array.from({ length: 64 }, () => document.createElement('button'));
    this.#buttons.forEach((button, index) => {
      button.type = 'button';
      button.tabIndex = index === 0 ? 0 : -1;
    });
    element.append(...this.#buttons);

    element.addEventListener('pointerdown', (event) => this.#press(event));
    element.addEventListener('pointermove', (event) => this.#move(event));
    element.addEventListener('pointerup', (event) => this.#release(event));
    element.addEventListener('pointercancel', () => {
      this.#cancelDrag();
      this.#isPressHandled = false;
    });
    element.addEventListener('click', (event) => this.#dropHandledClick(event), { capture: true });
    element.addEventListener('click', (event) => this.#click(event));
    element.addEventListener('keydown', (event) => this.#pressKey(event));
  }

  /**
   * @param {Position} position
   * @param {object} options
   * @param {number | null} options.lastMove
   * @param {boolean} options.isFlipped Whether Black sits at the bottom.
   */
  show(position, { lastMove, isFlipped }) {
    this.#closePicker();
    this.#cancelDrag();
    this.#isFlipped = isFlipped;
    this.#selected = NO_SQUARE;
    this.#arrangePieces(position, lastMove);

    const flipChanged = this.#labelsFlipped !== isFlipped;
    this.#labelsFlipped = isFlipped;
    const checkedKing = position.isInCheck() ? position.kingSquare(position.turn) : NO_SQUARE;
    this.#buttons.forEach((button, index) => {
      const square = this.#squareAtIndex(index);
      const name = squareName(square);
      const piece = position.board[square];
      const isLast =
        lastMove !== null && (square === fromSquare(lastMove) || square === toSquare(lastMove));
      const occupant = piece === EMPTY ? 'empty' : `${colorName(piece)} ${kindName(piece)}`;
      button.className = isLightSquare(square) ? 'light' : 'dark';
      button.classList.toggle('last', isLast);
      button.classList.toggle('check', square === checkedKing);
      button.setAttribute('aria-label', `${name}, ${occupant}`);
      button.setAttribute('aria-pressed', 'false');
      // The letters and numbers along the edges only change when the board flips.
      if (flipChanged) {
        if (index >= 56) button.textContent = name.charAt(0);
        if (index % 8 === 0) button.dataset.row = name.charAt(1);
      }
    });
  }

  // ---- Pieces ----

  /**
   * Moves the pieces already on screen to where they belong now, so a move, an undo, and a new
   * game all glide into place.
   *
   * @param {Position} position
   * @param {number | null} lastMove
   */
  #arrangePieces(position, lastMove) {
    const missing = this.#buttons
      .map((_, index) => this.#squareAtIndex(index))
      .filter((square) => position.board[square] !== EMPTY)
      .map((square) => ({ piece: position.board[square], square }));
    const loose = new Set(this.#pieces);
    this.#pieces = [];

    /** @param {(old: Piece, wanted: { piece: number, square: number }) => boolean} matches */
    const pair = (matches) => {
      for (const wanted of [...missing]) {
        const old = [...loose].find((candidate) => matches(candidate, wanted));
        if (old === undefined) continue;
        loose.delete(old);
        missing.splice(missing.indexOf(wanted), 1);
        if (old.square !== wanted.square) this.#raise(old);
        old.square = wanted.square;
        this.#pieces.push(old);
      }
    };
    pair((old, wanted) => old.piece === wanted.piece && old.square === wanted.square);
    pair((old, wanted) => old.piece === wanted.piece);

    for (const old of loose) {
      // A pawn that promotes still walks to the last row, where its new piece appears.
      const isPromoted = lastMove !== null && promotionOf(lastMove) && old.square === fromSquare(lastMove);
      if (isPromoted) old.square = toSquare(lastMove);
      this.#place(old);
      this.#fadeAway(old);
    }
    const promotedTo =
      lastMove !== null && promotionOf(lastMove) ? toSquare(lastMove) : NO_SQUARE;
    /** @type {HTMLImageElement[]} */
    const added = [];
    for (const { piece, square } of missing) {
      const entry = this.#createPiece(piece, square, square === promotedTo);
      this.#pieces.push(entry);
      added.push(entry.image);
    }
    for (const piece of this.#pieces) this.#place(piece);
    if (added.length > 0) {
      // One layout read lets every newly added piece start faded, then fade in together.
      void this.#element.offsetWidth;
      for (const image of added) image.classList.remove('gone');
    }
  }

  /**
   * @param {number} kindAndColor
   * @param {number} square
   * @param {boolean} isPromoted
   * @returns {Piece}
   */
  #createPiece(kindAndColor, square, isPromoted) {
    const image = pieceImage(kindAndColor);
    image.className = isPromoted ? 'piece gone promoted' : 'piece gone';
    const piece = { piece: kindAndColor, square, image };
    this.#place(piece);
    this.#element.append(image);
    return piece;
  }

  /** @param {Piece} piece */
  #fadeAway({ image }) {
    image.classList.add('gone');
    image.style.zIndex = '1';
    setTimeout(() => image.remove(), FADE_TIME);
  }

  /** @param {Piece} piece */
  #place({ square, image }) {
    const index = this.#indexOf(square);
    image.style.transform = `translate(${(index % 8) * 100}%, ${(index >> 3) * 100}%)`;
  }

  /** @param {Piece} piece */
  #raise({ image }) {
    image.style.zIndex = String(++this.#topLayer);
  }

  // ---- Choosing a move ----

  /** @param {number} square */
  #select(square) {
    this.#selected = square;
    const targets = this.#movesFrom(square).map(toSquare);
    this.#buttons.forEach((button, index) => {
      const here = this.#squareAtIndex(index);
      const isTarget = targets.includes(here);
      const isOccupied = this.#pieces.some((piece) => piece.square === here);
      button.classList.toggle('selected', here === square);
      button.classList.toggle('target', isTarget && !isOccupied);
      button.classList.toggle('capture', isTarget && isOccupied);
      button.setAttribute('aria-pressed', String(here === square));
    });
  }

  /**
   * Plays the selected piece to this square if it may go there.
   *
   * @param {number} square
   */
  #tryMoveTo(square) {
    const moves = this.#movesFrom(this.#selected).filter((move) => toSquare(move) === square);
    if (moves.length === 0) return false;
    if (moves.length === 1) this.#onMove(moves[0]);
    else this.#askPromotion(moves);
    return true;
  }

  /** What a tap or the Enter key does. @param {number} square */
  #choose(square) {
    if (this.#tryMoveTo(square)) return;
    const canMove = square !== this.#selected && this.#movesFrom(square).length > 0;
    this.#select(canMove ? square : NO_SQUARE);
  }

  // ---- Pointer ----

  /** @param {PointerEvent} event */
  #press(event) {
    if (!event.isPrimary || event.button !== 0) return;
    this.#isPressHandled = !this.#picker?.contains(/** @type {Node} */ (event.target));
    if (!this.#isPressHandled) return;
    if (this.#picker) {
      this.#cancelPromotion();
      return;
    }
    const rect = this.#element.getBoundingClientRect();
    const square = this.#squareAtPoint(event.clientX, event.clientY, rect);
    const wasSelected = square === this.#selected;
    if (this.#tryMoveTo(square)) return;
    const piece = this.#pieces.find((candidate) => candidate.square === square);
    if (piece === undefined || this.#movesFrom(square).length === 0) {
      this.#select(NO_SQUARE);
      return;
    }
    this.#select(square);
    this.#element.setPointerCapture(event.pointerId);
    const { clientX: startX, clientY: startY } = event;
    this.#drag = {
      piece,
      startX,
      startY,
      rect,
      isTouch: event.pointerType === 'touch',
      hasMoved: false,
      wasSelected,
      dropSquare: NO_SQUARE,
    };
    window.addEventListener('resize', this.#onWindowResize);
  }

  /** @param {PointerEvent} event */
  #move(event) {
    const drag = this.#drag;
    if (!drag || !event.isPrimary) return;
    if (!drag.hasMoved) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance < DRAG_START) return;
      drag.hasMoved = true;
      drag.piece.image.classList.add('dragged');
      this.#raise(drag.piece);
    }
    const { left, top, width } = drag.rect;
    const half = width / 16;
    const x = event.clientX - left - half;
    // Lift the sprite above a fingertip while keeping the drop target under the finger itself.
    const y = event.clientY - top - half - (drag.isTouch ? half : 0);
    drag.piece.image.style.transform = `translate(${x}px, ${y}px) scale(1.15)`;
    const square = this.#squareAtPoint(event.clientX, event.clientY, drag.rect);
    if (square !== drag.dropSquare) {
      drag.dropSquare = square;
      this.#markDrop(square);
    }
  }

  /** @param {PointerEvent} event */
  #release(event) {
    const drag = this.#drag;
    if (!drag || !event.isPrimary) return;
    const rect = this.#element.getBoundingClientRect();
    const boardMoved =
      Math.abs(rect.left - drag.rect.left) > 1 ||
      Math.abs(rect.top - drag.rect.top) > 1 ||
      Math.abs(rect.width - drag.rect.width) > 1 ||
      Math.abs(rect.height - drag.rect.height) > 1;
    const square = this.#squareAtPoint(event.clientX, event.clientY, rect);
    this.#cancelDrag();
    if (drag.hasMoved) {
      if (!boardMoved) this.#tryMoveTo(square);
    } else if (drag.wasSelected) {
      this.#select(NO_SQUARE);
    }
  }

  /** Lets go of the piece. Unless a move follows, it glides back to its square. */
  #cancelDrag() {
    if (!this.#drag) return;
    window.removeEventListener('resize', this.#onWindowResize);
    const { piece } = this.#drag;
    this.#drag = null;
    piece.image.classList.remove('dragged');
    this.#place(piece);
    this.#markDrop(NO_SQUARE);
  }

  /** @param {number} square */
  #markDrop(square) {
    this.#dropButton?.classList.remove('drop');
    this.#dropButton = null;
    if (square === NO_SQUARE) return;
    const button = this.#buttons[this.#indexOf(square)];
    if (!button.classList.contains('target') && !button.classList.contains('capture')) return;
    button.classList.add('drop');
    this.#dropButton = button;
  }

  // ---- Keyboard and screen readers ----

  /**
   * On a touch screen, the tap that opens the promotion picker would otherwise also click the
   * queen that has just appeared under the finger.
   *
   * @param {MouseEvent} event
   */
  #dropHandledClick(event) {
    const isFromKeyboard = event.detail === 0;
    if (this.#isPressHandled && !isFromKeyboard) event.stopPropagation();
    this.#isPressHandled = false;
  }

  /** @param {MouseEvent} event */
  #click(event) {
    const index = this.#buttons.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    if (index >= 0) this.#choose(this.#squareAtIndex(index));
  }

  /** @param {KeyboardEvent} event */
  #pressKey(event) {
    if (event.key === 'Escape') {
      if (this.#picker) this.#cancelPromotion();
      else this.#select(NO_SQUARE);
      return;
    }
    const arrow = ARROWS[event.key];
    const index = this.#buttons.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    if (arrow === undefined || index < 0) return;
    event.preventDefault();
    const column = Math.min(7, Math.max(0, (index % 8) + arrow[0]));
    const row = Math.min(7, Math.max(0, (index >> 3) - arrow[1]));
    this.#focus(row * 8 + column);
  }

  /** Only one square at a time is a tab stop. @param {number} index */
  #focus(index) {
    this.#buttons.forEach((button, i) => {
      button.tabIndex = i === index ? 0 : -1;
    });
    this.#buttons[index].focus();
  }

  // ---- Promotion ----

  /** @param {number[]} moves The same pawn move, once for each piece it can become. */
  #askPromotion(moves) {
    const from = fromSquare(moves[0]);
    const to = toSquare(moves[0]);
    const pawn = this.#pieces.find((piece) => piece.square === from);
    if (pawn === undefined) return;
    this.#raise(pawn);
    this.#place({ ...pawn, square: to });

    const picker = document.createElement('div');
    picker.className = 'picker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Promote to');
    picker.style.left = `${(this.#indexOf(to) % 8) * 12.5}%`;
    for (const kind of PROMOTION_KINDS) {
      const move = moves.find((candidate) => promotionOf(candidate) === kind);
      if (move === undefined) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', kindName(kind));
      button.append(pieceImage(kind | (pawn.piece & (WHITE | BLACK))));
      button.addEventListener('click', () => {
        this.#closePicker();
        this.#focus(this.#indexOf(to));
        this.#onMove(move);
      });
      picker.append(button);
    }
    this.#picker = picker;
    this.#element.append(picker);
    this.#element.classList.add('picking');
    document.addEventListener('pointerdown', this.#onDocumentPress);
    picker.querySelector('button')?.focus();
  }

  /** @param {boolean} [restoreFocus] */
  #cancelPromotion(restoreFocus = true) {
    this.#closePicker();
    for (const piece of this.#pieces) this.#place(piece);
    if (restoreFocus && this.#selected) this.#buttons[this.#indexOf(this.#selected)].focus();
    this.#select(NO_SQUARE);
  }

  #closePicker() {
    document.removeEventListener('pointerdown', this.#onDocumentPress);
    this.#picker?.remove();
    this.#picker = null;
    this.#element.classList.remove('picking');
  }

  // ---- Squares ----

  /** @param {number} index */
  #squareAtIndex(index) {
    const column = index % 8;
    const row = 7 - (index >> 3);
    return this.#isFlipped ? squareAt(7 - column, 7 - row) : squareAt(column, row);
  }

  /** @param {number} square */
  #indexOf(square) {
    const index = (7 - rowOf(square)) * 8 + columnOf(square);
    return this.#isFlipped ? 63 - index : index;
  }

  /** @param {number} clientX @param {number} clientY @param {DOMRect} rect */
  #squareAtPoint(clientX, clientY, rect) {
    const column = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    const isOnBoard = column >= 0 && column < 8 && row >= 0 && row < 8;
    return isOnBoard ? this.#squareAtIndex(row * 8 + column) : NO_SQUARE;
  }
}

/** @param {number} piece */
const colorName = (piece) => (piece & WHITE ? 'white' : 'black');

/** @param {number} piece */
export function pieceImage(piece) {
  const image = document.createElement('img');
  image.src = `pieces/${piece & WHITE ? 'w' : 'b'}${letterOf(piece).toUpperCase()}.svg`;
  image.alt = '';
  image.draggable = false;
  return image;
}
