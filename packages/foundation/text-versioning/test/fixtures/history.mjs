// DOC-D01-01 T05 fixture: deterministic raw-text generator only (seed 123456789), lifted from the reviewed
// representation lab (`rand`, `words`, `line`, `history`). No patch/encode/apply or oracle code is copied.
// One generator source shares one seed stream, so histories must be drawn in the PROOF order:
// small 10,000; append 300; scattered 300; json 300; rewrite 100.

export const HISTORY_PLAN = [
  ['small', 10_000],
  ['append', 300],
  ['scattered', 300],
  ['json', 300],
  ['rewrite', 100],
];

const words =
  'harbor gate candle merchant silver tower river witness caravan shadow stone court oath distant weather archive hidden keeper dispute lantern forest copper mountain bridge rumor council winter northern passage'.split(' ');

/** Returns { history(kind, n) } sharing one seeded stream (lab semantics: seed is not reset between histories). */
export function createHistorySource(initialSeed = 123456789) {
  let seed = initialSeed;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const line = (i) => `${i}: ${Array.from({ length: 18 }, () => words[rand() % words.length]).join(' ')} (${rand().toString(16)})`;
  function* history(kind, n) {
    let rows = Array.from({ length: 160 }, (_, i) => line(i));
    for (let i = 0; i < n; i += 1) {
      if (i) {
        if (kind === 'rewrite') rows = rows.map((_, j) => line(j));
        else if (kind === 'append') rows.push(line(rows.length));
        else if (kind === 'scattered') {
          for (let k = 0; k < 8; k += 1) {
            const j = rand() % rows.length;
            rows[j] = line(j);
          }
        } else {
          const j = rand() % rows.length;
          rows[j] = line(j);
        }
      }
      // Raw exact text: formatted JSON (two-space indent) for the json history, plain lines otherwise.
      yield kind === 'json'
        ? JSON.stringify(rows.map((text, j) => ({ id: j, text, active: j % 3 === 0 })), null, 2)
        : rows.join('\n') + '\n';
    }
  }
  return { history };
}
