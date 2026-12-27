// Keeps the game in this browser, so it is still there after closing the page.

const KEY = 'chess-game';

/** @typedef {{ moves: string[], playsBlack: boolean }} SavedGame */

/** @returns {SavedGame} */
export function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      moves: Array.isArray(saved?.moves) ? saved.moves : [],
      playsBlack: saved?.playsBlack === true,
    };
  } catch {
    // Storage is blocked or holds something else. Start a new game.
    return { moves: [], playsBlack: false };
  }
}

/** @param {SavedGame} game */
export function saveGame(game) {
  try {
    localStorage.setItem(KEY, JSON.stringify(game));
  } catch {
    // Storage is blocked or full. The game works without it.
  }
}
