// Codeforces-style rating: https://codeforces.com/blog/entry/20762
export const START_RATING = 1200;
const TITLES = [[2500, 'Grandmaster'], [2200, 'Master'], [1900, 'Expert'], [1600, 'Specialist'], [1400, 'Practitioner'], [1200, 'Learner'], [-Infinity, 'Novice']];
export const title = (r) => (r == null ? 'Unrated' : TITLES.find(([min]) => r >= min)[1]);

const beats = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

/** players: [{ rating, rank }] with ties sharing a rank. Returns the change for each. */
export function ratingChanges(players) {
  const n = players.length;
  if (n < 2) return players.map(() => 0);
  const seed = (r, skip) => players.reduce((s, p, j) => (j === skip ? s : s + beats(p.rating, r)), 1);
  const change = players.map((p, i) => {
    const tied = players.filter((q) => q.rank === p.rank).length;
    const rank = p.rank + (tied - 1) / 2; // average place, so ties are fair
    const target = Math.sqrt(rank * seed(p.rating, i));
    let lo = 1, hi = 8000;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (seed(mid, i) < target) hi = mid; else lo = mid; }
    return (lo - p.rating) / 2;
  });
  const mean = change.reduce((a, b) => a + b, 0) / n; // keep the total from inflating
  return change.map((d) => Math.round(d - mean));
}
