// The part of chess.js 0.11 that the tests and the benchmark use. It ships without types.
declare module 'chess.js' {
  export interface Move {
    from: string;
    to: string;
    promotion?: string;
  }
  export class Chess {
    constructor(fen?: string);
    fen(): string;
    moves(options: { verbose: true }): Move[];
    move(move: Move): Move | null;
    in_check(): boolean;
    insufficient_material(): boolean;
  }
}
