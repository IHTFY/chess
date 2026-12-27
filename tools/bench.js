// Times the old engine against the new one on the same positions, at the depth the old one
// used, then the new one at greater depths. Run it with `pnpm bench`.
//
// The work is split over a few processes to finish in about a minute. Both engines are timed by
// the processor time they use, so other programs running on the machine disturb it less.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Chess } from 'chess.js';
import { Position } from '../site/engine/position.js';
import { findBestMove } from '../site/engine/search.js';
import { BENCH_POSITIONS } from './bench-positions.js';
import { oldEngineMove } from './old-engine.js';

const OLD_DEPTH = 3;
const NEW_DEPTHS = [3, 4, 5, 6];
const RUNS = 3;
const AT_ONCE = 6;

/** @typedef {{ time: number, positions: number }} Result Milliseconds and positions searched. */

/**
 * A search too quick for the clock is repeated, and the average counts.
 *
 * @param {() => number} search Returns how many positions it visited.
 * @returns {Result}
 */
function measure(search) {
  const start = process.threadCpuUsage().user;
  let time = 0;
  let positions = 0;
  let searches = 0;
  while (time < 100) {
    positions += search();
    searches++;
    time = (process.threadCpuUsage().user - start) / 1000;
  }
  return { time: time / searches, positions: Math.round(positions / searches) };
}

/**
 * One run of the old engine and of every depth of the new one, after a short warm-up.
 *
 * @param {string} fen
 */
function measurePosition(fen) {
  const game = new Chess(fen);
  const position = new Position(fen);
  oldEngineMove(game, OLD_DEPTH - 1);
  for (let i = 0; i < 5; i++) findBestMove(position, 4);
  return [
    measure(() => oldEngineMove(game, OLD_DEPTH).nodes),
    ...NEW_DEPTHS.map((depth) => measure(() => findBestMove(position, depth).positions)),
  ];
}

/** @param {number[]} numbers */
const median = (numbers) => numbers.toSorted((a, b) => a - b)[numbers.length >> 1];

/** @param {Result[]} results @returns {Result} */
const middle = (results) => ({
  time: median(results.map(({ time }) => time)),
  positions: median(results.map(({ positions }) => positions)),
});

/** @param {Result[]} results @returns {Result} */
const total = (results) => ({
  time: results.reduce((sum, { time }) => sum + time, 0),
  positions: results.reduce((sum, { positions }) => sum + positions, 0),
});

/** @param {number} time */
const formatTime = (time) => `${time < 10 ? time.toFixed(time < 1 ? 2 : 1) : time.toFixed(0)} ms`;

/** @param {string} name @param {Result[]} results */
function printRow(name, results) {
  const cells = results.map(
    ({ time, positions }) =>
      formatTime(time).padStart(10) + positions.toLocaleString('en-US').padStart(10),
  );
  console.log(name.padEnd(20) + cells.join(' '));
}

async function measureAll() {
  const run = promisify(execFile);
  /** @type {Result[][][]} For each position, its runs. For each run, its engines and depths. */
  const runs = BENCH_POSITIONS.map(() => []);
  const jobs = Array.from({ length: RUNS }, () => [...BENCH_POSITIONS.keys()]).flat();
  // Positions with the most moves take longest. Starting with them keeps every process busy.
  const moveCounts = BENCH_POSITIONS.map(({ fen }) => new Position(fen).legalMoves().length);
  jobs.sort((a, b) => moveCounts[b] - moveCounts[a]);
  const workThroughJobs = async () => {
    for (let index = jobs.shift(); index !== undefined; index = jobs.shift()) {
      const { stdout } = await run(process.execPath, [import.meta.filename, String(index)]);
      runs[index].push(JSON.parse(stdout));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, workThroughJobs));

  const heads = [`old, depth ${OLD_DEPTH}`, ...NEW_DEPTHS.map((depth) => `new, depth ${depth}`)];
  const rows = runs.map((ofPosition) =>
    heads.map((_, column) => middle(ofPosition.map((results) => results[column]))),
  );
  const totals = heads.map((_, column) => total(rows.map((row) => row[column])));

  console.log(`Time per move and positions searched, the middle of ${RUNS} runs\n`);
  console.log(''.padEnd(20) + heads.map((head) => head.padStart(20)).join(' '));
  BENCH_POSITIONS.forEach(({ name }, index) => printRow(name, rows[index]));
  printRow('all together', totals);
  const factor = Math.round(totals[0].time / totals[1].time);
  console.log(`\nAt depth ${OLD_DEPTH} the new engine is ${factor.toLocaleString('en-US')} times as fast.`);
}

const index = process.argv[2];
if (index === undefined) await measureAll();
else console.log(JSON.stringify(measurePosition(BENCH_POSITIONS[Number(index)].fen)));
