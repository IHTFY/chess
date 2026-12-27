// The page's side of the worker that runs the search.

/** Leaves time for the player's own move to finish on screen before the reply starts. */
const SHORTEST_REPLY = 350;

export class Engine {
  #worker = startWorker();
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
    const worker = this.#worker;
    const answer = new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = () => reject(new Error('The engine worker failed'));
    });
    worker.postMessage(moves);
    const [move] = await Promise.all([answer, new Promise((done) => setTimeout(done, SHORTEST_REPLY))]);
    // The worker may have been replaced during the wait, after it had already answered.
    if (worker !== this.#worker) return new Promise(() => {});
    this.#isBusy = false;
    return move;
  }

  /** Drops the question it is working on, if any. */
  stop() {
    if (!this.#isBusy) return;
    this.#worker.terminate();
    this.#worker = startWorker();
    this.#isBusy = false;
  }
}

const startWorker = () =>
  new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
