// Twelve positions with Black to move, because the old engine only ever played Black.
export const BENCH_POSITIONS = [
  { name: 'after 1. e4', fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' },
  { name: 'Italian Game', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3' },
  { name: "Queen's Gambit", fen: 'rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 1 4' },
  { name: 'Sicilian', fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N1B3/PPP2PPP/R2QKB1R b KQkq - 1 6' },
  { name: 'Kiwipete', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b KQkq - 0 1' },
  { name: 'open middlegame', fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 b - - 0 10' },
  { name: 'closed middlegame', fen: 'r1bq1rk1/pp1nbppp/2n1p3/2ppP3/3P1P2/2PB1N2/PP1N2PP/R1BQ1RK1 b - - 3 9' },
  { name: 'opposite castling', fen: '2kr3r/pp1nbppp/2p1pn2/q4b2/3P1B2/2N2N1P/PPPQBPP1/2KR3R b - - 4 12' },
  { name: 'many captures', fen: 'r2q1rk1/pb1n1ppp/1p2pn2/2ppN3/1bPP4/1PNBP3/PB3PPP/R2Q1RK1 b - - 1 11' },
  { name: 'queenless', fen: 'r3r1k1/pp3ppp/2p2n2/3p4/3P4/2N1P3/PP3PPP/R1R3K1 b - - 0 18' },
  { name: 'rook endgame', fen: '8/1p3pk1/p5p1/3r3p/7P/1P3KP1/P4P2/4R3 b - - 0 34' },
  { name: 'pawn endgame', fen: '8/5pk1/p5p1/1p5p/1P2P2P/P4KP1/5P2/8 b - - 0 40' },
];
