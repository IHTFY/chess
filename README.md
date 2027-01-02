# Chess Engine

A small chess engine and a page to play against it: https://chess.ihtfy.com

The engine is meant to be read. It uses one classic algorithm, it knows nothing about chess
except the rules and what each piece is worth, and it runs entirely in your browser.

## How it picks a move

**It counts material.** A pawn is worth 15 points, a knight 80, a bishop 85, a rook 130, and a
queen 260. The score of a position is White's points minus Black's. This is the engine's whole
idea of a good position, and it is in one short file, [`evaluate.js`](site/engine/evaluate.js).

**It looks six moves ahead.** That means three of its own and three of yours. It tries every
move it has, every reply you have, every answer to those, and so on, and counts the material at
the end of each line. Then it works backward. On its own turns it assumes it will pick the line
with the best score, and on yours it assumes you will pick the one that is worst for it. The
move it plays is the one that leaves it best off against your best replies. This is called
minimax.

Suppose its queen can take a pawn that another pawn defends. Looking one move ahead, that wins
15 points. Looking two moves ahead, it sees the queen being taken back, which costs 260, and
leaves the pawn alone.

**It skips lines that cannot matter.** Say the engine has already found a move that keeps the
material even. It starts on the next move and finds that your first reply wins a rook. It does
not need your other replies: this move is already worse than the one it has. This is called
alpha-beta pruning. It gives exactly the same score as looking at everything, with far less work.

It saves the most when good moves are looked at first, so the engine tries captures before other
moves. It starts with the ones that win the most valuable piece with the least valuable one. Before
a full search at depth 4 or more, it also takes a quick shallow look at its own moves so obvious
blunders go last and immediate wins go first, while equal moves keep their shuffled order; at depth
6 or more, it checks two plies shallower and tries that winner first.

**Checkmate and draws have fixed scores.** Checkmate is worth more than any amount of material,
and a quicker mate is worth more than a slower one. Stalemate, a position that comes up for the
third time, 50 moves without a capture or a pawn move, and too few pieces to mate all count as
zero. An engine that is losing will try to reach them.

**It picks at random between equal moves.** With only material to go on, many moves score the
same, most of all in the opening. The engine shuffles its moves before it starts, so it does not
play the same game every time.

The search is in [`search.js`](site/engine/search.js), under 250 lines with comments. The rules of
chess are in [`position.js`](site/engine/position.js).

## What it cannot see

The engine does not know that knights belong near the center, that a king needs shelter, or that
a passed pawn is dangerous. It also stops after exactly six moves, even in the middle of an
exchange, so it can think it has won a piece that is about to be taken back.

## Teach it something

Write a function that takes a position and returns points: positive is good for White, negative
is good for Black. Add it to the `HEURISTICS` list in [`evaluate.js`](site/engine/evaluate.js).
This one gives each side 10 points for having both bishops:

```js
/** @param {Position} position */
function bishopPair({ board }) {
  let white = 0;
  let black = 0;
  for (const piece of board) {
    if (piece === (WHITE | BISHOP)) white++;
    if (piece === (BLACK | BISHOP)) black++;
  }
  return (white > 1 ? 10 : 0) - (black > 1 ? 10 : 0);
}

export const HEURISTICS = [bishopPair];
```

Add `WHITE` to the import at the top of the file, and the search picks the function up without any
other change. The engine will take longer to move, because it runs each heuristic at the end of
every line and can no longer take its material-only shortcuts on the last two moves. Start by
lowering `SEARCH_DEPTH` in `search.js` from 6 to 5.

## Run it

The site is the `site` folder as it is. It has no build step and no dependencies. The tests need
[pnpm](https://pnpm.io).

```sh
pnpm start         # Serve the page on http://localhost:7521
pnpm install       # Install what the tests need
pnpm check         # Lint, check types, and run every test
pnpm bench         # Time the engine against the one this site used before
pnpm run deploy    # Publish the site folder to the gh-pages branch
```

The tests compare the engine's legal moves with [chess.js](https://github.com/jhlywa/chess.js)
through random games and with the known move counts of five test positions. They also compare its
scores with plain minimax that skips nothing.

## Credits

The pieces are [Chessnut](https://github.com/LexLuengas/chessnut-pieces) by Alexis Luengas, under
the [Apache License 2.0](site/pieces/LICENSE.txt).
