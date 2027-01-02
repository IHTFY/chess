// The page's side of the worker that runs the search.

/** Leaves time for the player's own move to finish on screen before the reply starts. */
const SHORTEST_REPLY = 350;

export class Engine {
  #current = startWorker();
  #isBusy = false;

  /**
   * The engine's reply to a game. Only one question can be open at a time, and one that is
   * stopped never answers.
   *
   * @param {number[]} moves Every move of the game so far.
   * @returns {Promise<number>}
   */
  async reply(moves) {
    this.#isBusy = true;
    const asked = this.#current;
    const answer = new Promise((resolve) => {
      asked.worker.onmessage = ({ data }) => {
        asked.worker.onmessage = null;
        resolve(data);
      };
    });
    asked.worker.postMessage(moves);
    const [move] = await Promise.all([
      Promise.race([answer, asked.failure]),
      new Promise((done) => setTimeout(done, SHORTEST_REPLY)),
    ]);
    // The worker may have been replaced during the wait, after it had already answered.
    if (asked !== this.#current) return new Promise(() => {});
    // It stays busy, so that Undo or New game starts another worker.
    if (move === null) throw new Error('The engine worker failed');
    this.#isBusy = false;
    return move;
  }

  /** Drops the question it is working on, if any. */
  stop() {
    if (!this.#isBusy) return;
    this.#current.worker.terminate();
    this.#current = startWorker();
    this.#isBusy = false;
  }
}

/** A worker can fail as soon as it starts, before it is asked anything, so `failure` listens now. */
function startWorker() {
  const worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
  const failure = new Promise((resolve) => {
    worker.onerror = () => resolve(null);
    worker.onmessageerror = () => resolve(null);
  });
  return { worker, failure };
}
