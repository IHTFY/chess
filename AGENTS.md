# Agent instructions

Chess Engine is a small chess engine and a page to play it on, live at https://chess.ihtfy.com.

Security stage: public

Polish: high: tests come with logic changes, and every pull request gets a code review before it merges.

- **Keep the engine simple.** It is minimax with alpha-beta pruning, written so that someone who plays chess can read it. Do not add an opening book, transposition tables, quiescence search, null-move pruning, killer or history tables, WebAssembly, or an outside engine unless the owner asks for it.
- **The owner chooses the heuristics.** They go in `site/engine/evaluate.js`, in the `HEURISTICS` list. Do not change the piece values or add a term unasked.
- **Search depth** is one constant, `SEARCH_DEPTH` in `site/engine/search.js`. A typical middlegame move should take under a second on a phone. Measure on a real one before raising it.
- **The site** is plain ES modules in `site/`, with no framework, build step, or runtime dependency. `site/engine/` knows nothing about the page, and `site/app/board.js` knows none of the rules.
- **Before a pull request,** run `pnpm check`. After a change to the search or the moves, also run `pnpm bench`, and `GAMES=250 pnpm test` for a longer comparison with chess.js.
- **Update the README** when the algorithm, the depth, or the way to add a heuristic changes. The page links to its "How it picks a move" section.
- **Publishing** is `pnpm run deploy` from an up-to-date `master`. It replaces the `gh-pages` branch with `site/`, which must keep `CNAME` and `.nojekyll`, or the domain stops working.
- **Third-party files** need their license checked at the source and their notice kept beside them, as in `site/pieces/`.

Work on a branch, open a pull request against `master`, and merge after checks pass.

Commits, pull requests, issues, and files here are public. Keep out secrets, personal details, local machine paths, and the names of the tools or models that wrote or reviewed the code.
