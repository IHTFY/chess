// The search this site used until 2026, kept so the new one can be timed against it.
// @ts-nocheck
// Only the counter (`nodes`) and the export at the bottom are new.
const AI = {
  COLOR: -1, // black = -1, white = 1
};
let nodes = 0;

const shuffle = (a) => {
  for (let i = 0; i < a.length - 1; i++) {
    let j = i + Math.floor(Math.random() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* AI */

const getPieceValue = (piece) => {
  if (piece === null) {
    return 0;
  }
  return ({
    p: 15,
    n: 80,
    b: 85,
    r: 130,
    q: 260,
    k: 1000
  }[piece.type.toLowerCase()]) * (piece.color === 'w' ? 1 : -1);

}

const evaluateBoard = (board) => {
  let materialBalance = 0;
  let totalEvaluation = 0;

  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      materialBalance += getPieceValue(board[i][j]);
    }
  }

  totalEvaluation = materialBalance;

  return totalEvaluation;
}

const minimaxRoot = (depth, game, isBlack) => {
  let newGameMoves = shuffle(game.moves());
  let bestMove = null;
  let bestScore = -Infinity;

  for (let newGameMove of newGameMoves) {
    game.move(newGameMove);
    let moveScore = minimax(depth - 1, game, -Infinity, Infinity, !isBlack);
    game.undo();
    if (moveScore >= bestScore) {
      bestScore = moveScore;
      bestMove = newGameMove;
    }
  }


  return bestMove;
};

const minimax = (depth, game, alpha, beta, isWhite) => {
  nodes += 1;
  if (depth === 0) {
    return AI.COLOR * evaluateBoard(game.board());
  }

  let newGameMoves = shuffle(game.moves());
  let bestMove = isWhite ? -Infinity : Infinity;

  for (let newGameMove of newGameMoves) {
    game.move(newGameMove);
    bestMove = isWhite ?
      Math.max(bestMove, minimax(depth - 1, game, alpha, beta, !isWhite)) :
      Math.min(bestMove, minimax(depth - 1, game, alpha, beta, !isWhite));
    game.undo();
    if (isWhite) {
      alpha = Math.max(alpha, bestMove);
    } else {
      beta = Math.min(beta, bestMove);
    }
    if (beta <= alpha) {
      return bestMove;
    }
  }

  return bestMove;
}

/** Picks Black's move the old way, on a chess.js game, and says how many positions it visited. */
export function oldEngineMove(game, depth) {
  nodes = 0;
  const move = minimaxRoot(depth, game, AI.COLOR === -1);
  return { move, nodes };
}
