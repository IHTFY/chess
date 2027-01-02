// Puts the game, the board, and the engine together.

import { BLACK, KING, opponentOf, PAWN, WHITE } from '../engine/pieces.js';
import { fromSquare } from '../engine/position.js';
import { Board, pieceImage } from './board.js';
import { Engine } from './engine.js';
import { Game } from './game.js';
import { describeMove } from './notation.js';
import { loadGame, saveGame } from './storage.js';

/** @typedef {import('./game.js').Result} Result */

/** What players usually count a piece as, for the lead shown beside the board. */
const POINTS = [0, 1, 3, 3, 5, 9, 0];

const engine = new Engine();
const saved = loadGame();
let game = Game.fromMoveNames(saved.moves);
let playerColor = saved.playsBlack ? BLACK : WHITE;
/** The game that New game replaced, until the new one gets under way. */
let replacedGame = /** @type {Game | null} */ (null);
const pieceCounts = new Uint8Array(24);
/** @type {Map<HTMLElement, string>} */
const shownMaterial = new Map();
/** @type {Game | null} */
let renderedMovesGame = null;
let renderedPlies = 0;

const element = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const undoButton = /** @type {HTMLButtonElement} */ (element('undo'));
const newGameButton = /** @type {HTMLButtonElement} */ (element('new-game'));
const switchButton = /** @type {HTMLButtonElement} */ (element('switch-sides'));

const board = new Board(element('board'), {
  movesFrom: (square) =>
    isPlayersTurn(game.result) ? game.legalMoves.filter((move) => fromSquare(move) === square) : [],
  onMove: (move) => {
    replacedGame = null;
    game.play(move);
    const result = game.result;
    continueGame(result);
    if (result !== null) announce(statusText(result));
  },
});

/** @param {Result | null} result */
const isPlayersTurn = (result) => result === null && game.position.turn === playerColor;

/**
 * Shows where the game stands and lets the engine move if it is its turn.
 *
 * @param {Result | null} [result]
 */
async function continueGame(result = game.result) {
  show(result);
  if (result !== null || isPlayersTurn(result)) return;
  const asked = game;
  try {
    const move = await engine.reply(asked.played.map((played) => played.move));
    const text = describeMove(asked.position, move);
    asked.play(move);
    const after = asked.result;
    show(after);
    announce(`Engine: ${text}. ${statusText(after)}`);
  } catch {
    element('status').textContent = 'The engine stopped working. Reload the page to continue.';
  }
}

// ---- Buttons ----

newGameButton.addEventListener('click', () => {
  if (game.played.length === 0) return;
  engine.stop();
  if (game.played.length >= playersFirstMove()) replacedGame = game;
  game = new Game();
  announce('');
  continueGame();
});

undoButton.addEventListener('click', () => {
  engine.stop();
  if (replacedGame) {
    game = replacedGame;
    replacedGame = null;
  } else {
    do game.undo();
    while (game.played.length > 0 && game.position.turn !== playerColor);
  }
  announce('');
  continueGame();
});

switchButton.addEventListener('click', () => {
  engine.stop();
  replacedGame = null;
  playerColor = opponentOf(playerColor);
  if (game.result !== null) game = new Game();
  announce('');
  continueGame();
});

/** The move count once the player has made at least one move. */
const playersFirstMove = () => (playerColor === WHITE ? 1 : 2);

/** The engine's opening move alone is nothing to take back: it would only play again. */
function canUndo() {
  return replacedGame !== null || game.played.length >= playersFirstMove();
}

// ---- Showing the game ----

/** @param {Result | null} result */
function show(result) {
  const lastMove = game.played.at(-1)?.move ?? null;
  board.show(game.position, { lastMove, isFlipped: playerColor === BLACK });
  element('status').textContent = statusText(result);
  countAllPieces();
  showMaterial(element('engine-player'), opponentOf(playerColor));
  showMaterial(element('you-player'), playerColor);
  showMoves();
  undoButton.disabled = !canUndo();
  newGameButton.disabled = game.played.length === 0;
  newGameButton.classList.toggle('primary', result !== null);
  saveGame({ moves: game.moveNames, playsBlack: playerColor === BLACK });
}

/** @param {Result | null} result */
function statusText(result) {
  if (result === null) {
    if (!isPlayersTurn(result)) return 'Thinking';
    return game.position.isInCheck() ? 'Your move, you are in check' : 'Your move';
  }
  if (result.winner === null) return `Draw. ${result.reason}.`;
  return `${result.reason}. ${result.winner === playerColor ? 'You win' : 'The engine wins'}.`;
}

function countAllPieces() {
  pieceCounts.fill(0);
  const { board } = game.position;
  for (let i = 0; i < board.length; i++) {
    const piece = board[i];
    if (piece > 0 && piece < 24) pieceCounts[piece]++;
  }
}

/**
 * Shows the pieces one side is ahead by, and by how many points.
 *
 * @param {HTMLElement} strip
 * @param {number} color
 */
function showMaterial(strip, color) {
  const enemy = opponentOf(color);
  let key = String(color);
  let lead = 0;
  /** @type {number[]} */
  const counts = [];
  for (let kind = PAWN; kind < KING; kind++) {
    const ahead = pieceCounts[kind | color] - pieceCounts[kind | enemy];
    lead += ahead * POINTS[kind];
    counts.push(ahead);
    key += `,${ahead}`;
  }
  if (shownMaterial.get(strip) === key) return;
  shownMaterial.set(strip, key);

  const images = [];
  for (let kind = PAWN; kind < KING; kind++) {
    const ahead = counts[kind - PAWN];
    for (let i = 0; i < ahead; i++) {
      const image = pieceImage(kind | enemy);
      if (i === 0) image.className = 'new-kind';
      images.push(image);
    }
  }
  strip.querySelector('.taken')?.replaceChildren(...images);
  const leadText = /** @type {HTMLElement} */ (strip.querySelector('.lead'));
  leadText.textContent = lead > 0 ? `+${lead}` : '';
}

function showMoves() {
  const list = element('moves');
  const total = game.played.length;
  if (renderedMovesGame === game && total === renderedPlies) return;
  if (renderedMovesGame === game && total > renderedPlies) {
    for (let i = renderedPlies; i < total; i++) appendMoveCell(list, i, game.played[i].notation);
  } else {
    const rows = [];
    for (let i = 0; i < total; i += 2) {
      const row = document.createElement('li');
      row.append(moveSpan(`${i / 2 + 1}.`, 'number'), moveSpan(game.played[i].notation));
      if (i + 1 < total) row.append(moveSpan(game.played[i + 1].notation));
      rows.push(row);
    }
    list.replaceChildren(...rows);
  }
  renderedMovesGame = game;
  renderedPlies = total;
  list.scrollTop = list.scrollHeight;
}

/**
 * @param {HTMLElement} list
 * @param {number} ply
 * @param {string} notation
 */
function appendMoveCell(list, ply, notation) {
  if (ply % 2 === 0) {
    const row = document.createElement('li');
    row.append(moveSpan(`${ply / 2 + 1}.`, 'number'), moveSpan(notation));
    list.append(row);
  } else {
    list.lastElementChild?.append(moveSpan(notation));
  }
}

/** @param {string} text @param {string} [className] */
function moveSpan(text, className) {
  const cell = document.createElement('span');
  if (className) cell.className = className;
  cell.textContent = text;
  return cell;
}

// ---- For screen readers ----

/** @param {string} text */
function announce(text) {
  element('announcer').textContent = text;
}

continueGame();
