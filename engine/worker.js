// Runs the search away from the page, so the page stays smooth while the engine thinks.

import { Position } from './position.js';
import { findBestMove } from './search.js';

const position = new Position();

// The whole game comes in, not only the position, so the engine can see repetitions coming.
addEventListener('message', (/** @type {MessageEvent<number[]>} */ { data: moves }) => {
  while (position.ply > 0) position.undo();
  for (const move of moves) position.play(move);
  postMessage(findBestMove(position).move);
});
