// Puts the game, the board, and the engine together.

import { BLACK, KING, opponentOf, PAWN, WHITE } from '../engine/pieces.js';
import { fromSquare, squareName, toSquare } from '../engine/position.js';
import { Board, pieceImage } from './board.js';
import { Engine } from './engine.js';
import { Game } from './game.js';
import { kindName } from './notation.js';
import { loadGame, saveGame } from './storage.js';

/** @typedef {import('../engine/position.js').Position} Position */

/** What players usually count a piece as, for the lead shown beside the board. */
const POINTS = [0, 1, 3, 3, 5, 9, 0];

const engine = new Engine();
const saved = loadGame();
let game = Game.fromMoveNames(saved.moves);
let playerColor = saved.playsBlack ? BLACK : WHITE;
/** The game that New game replaced, until a move is played in the new one. */
let replacedGame = /** @type {Game | null} */ (null);

const element = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const undoButton = /** @type {HTMLButtonElement} */ (element('undo'));
const newGameButton = /** @type {HTMLButtonElement} */ (element('new-game'));
const switchButton = /** @type {HTMLButtonElement} */ (element('switch-sides'));

const board = new Board(element('board'), {
  movesFrom: (square) =>
    isPlayersTurn() ? game.legalMoves.filter((move) => fromSquare(move) === square) : [],
  onMove: (move) => {
    replacedGame = null;
    game.play(move);
    continueGame();
  },
});

const isPlayersTurn = () => game.result === null && game.position.turn === playerColor;

/** Shows where the game stands and lets the engine move if it is its turn. */
async function continueGame() {
  show();
  if (game.result !== null || isPlayersTurn()) return;
  const asked = game;
  try {
    const move = await engine.reply(asked.played.map((played) => played.move));
    const text = describeMove(asked.position, move);
    asked.play(move);
    show();
    announce(`Engine: ${text}. ${statusText()}`);
  } catch {
    element('status').textContent = 'The engine stopped working. Reload the page to continue.';
  }
}

// ---- Buttons ----

newGameButton.addEventListener('click', () => {
  if (game.played.length === 0) return;
  engine.stop();
  replacedGame = game;
  game = new Game();
  continueGame();
});

undoButton.addEventListener('click', () => {
  engine.stop();
  if (replacedGame) {
    game = replacedGame;
    replacedGame = null;
  } else {
    do game.undo();
    while (game.position.turn !== playerColor);
  }
  continueGame();
});

switchButton.addEventListener('click', () => {
  engine.stop();
  playerColor = opponentOf(playerColor);
  continueGame();
});

/** The engine's opening move alone is nothing to take back: it would only play again. */
function canUndo() {
  const playersFirstMove = playerColor === WHITE ? 1 : 2;
  return replacedGame !== null || game.played.length >= playersFirstMove;
}

// ---- Showing the game ----

function show() {
  const lastMove = game.played.at(-1)?.move ?? null;
  board.show(game.position, { lastMove, isFlipped: playerColor === BLACK });
  element('status').textContent = statusText();
  showMaterial(element('engine-player'), opponentOf(playerColor));
  showMaterial(element('you-player'), playerColor);
  showMoves();
  undoButton.disabled = !canUndo();
  newGameButton.disabled = game.played.length === 0;
  newGameButton.classList.toggle('primary', game.result !== null);
  saveGame({ moves: game.moveNames, playsBlack: playerColor === BLACK });
}

function statusText() {
  const { result } = game;
  if (result === null) {
    if (!isPlayersTurn()) return 'Thinking';
    return game.position.isInCheck() ? 'Your move, you are in check' : 'Your move';
  }
  if (result.winner === null) return `Draw. ${result.reason}.`;
  return `${result.reason}. ${result.winner === playerColor ? 'You win' : 'The engine wins'}.`;
}

/**
 * Shows the pieces one side is ahead by, and by how many points.
 *
 * @param {HTMLElement} strip
 * @param {number} color
 */
function showMaterial(strip, color) {
  const enemy = opponentOf(color);
  const images = [];
  let lead = 0;
  for (let kind = PAWN; kind < KING; kind++) {
    const ahead = countPieces(kind | color) - countPieces(kind | enemy);
    lead += ahead * POINTS[kind];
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

/** @param {number} piece */
const countPieces = (piece) => game.position.board.filter((other) => other === piece).length;

function showMoves() {
  const list = element('moves');
  const rows = [];
  for (let i = 0; i < game.played.length; i += 2) {
    const row = document.createElement('li');
    const pair = game.played.slice(i, i + 2).map(({ notation }) => notation);
    [`${i / 2 + 1}.`, ...pair].forEach((text, column) => {
      const cell = document.createElement('span');
      if (column === 0) cell.className = 'number';
      cell.textContent = text;
      row.append(cell);
    });
    rows.push(row);
  }
  list.replaceChildren(...rows);
  list.scrollTop = list.scrollHeight;
}

// ---- For screen readers ----

/** @param {string} text */
function announce(text) {
  element('announcer').textContent = text;
}

/** @param {Position} position The position before the move. @param {number} move */
function describeMove(position, move) {
  const victim = position.board[toSquare(move)];
  const mover = kindName(position.board[fromSquare(move)]);
  const capture = victim ? `, takes ${kindName(victim)}` : '';
  return `${mover} ${squareName(fromSquare(move))} to ${squareName(toSquare(move))}${capture}`;
}

continueGame();
