const FREE = new Set(['compile_error', 'blocked', 'judge_error', 'pending']);
const PENALTY_MIN = 10;

/**
 * scoring "icpc":    a problem is worth its points only when fully solved.
 * scoring "partial": a problem is worth points x best test score.
 * Ties go to the lower penalty: minutes until the best result, plus 10 for each earlier failed attempt.
 */
export function standings({ scoring, startsAt, problems, participants, submissions }) {
  const cells = new Map();
  for (const s of [...submissions].sort((a, b) => a.created_at - b.created_at || a.id - b.id)) {
    if (FREE.has(s.status)) continue;
    const key = `${s.user_id}/${s.slug}`;
    const c = cells.get(key) ?? { tries: 0, best: 0, at: null, triesBefore: 0 };
    const value = scoring === 'icpc' ? (s.status === 'accepted' ? 100 : 0) : s.score;
    if (value > c.best) Object.assign(c, { best: value, at: s.created_at, triesBefore: c.tries });
    if (c.best < 100 || c.at === s.created_at) c.tries++;
    cells.set(key, c);
  }
  const rows = participants.map((u) => {
    let score = 0, penalty = 0, attempted = false;
    const results = problems.map((p) => {
      const c = cells.get(`${u.id}/${p.slug}`);
      if (!c) return null;
      attempted = true;
      const points = Math.round(p.points * c.best / 100);
      const minutes = c.at == null ? null : Math.floor((c.at - startsAt) / 60000);
      if (points) { score += points; penalty += minutes + PENALTY_MIN * c.triesBefore; }
      return { points, tries: c.tries, minutes, solved: c.best === 100 };
    });
    return { ...u, score, penalty, attempted, results };
  });
  rows.sort((a, b) => b.score - a.score || a.penalty - b.penalty || b.attempted - a.attempted || a.handle.localeCompare(b.handle));
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    r.rank = p && p.score === r.score && p.penalty === r.penalty ? p.rank : i + 1;
  });
  return rows;
}
