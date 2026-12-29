import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './python.js';

const dir = path.join(ROOT, 'challenges');
const read = (...p) => readFileSync(path.join(dir, ...p), 'utf8');

/** Built-in challenges, plus the debugging exercise that goes with each. */
export const bank = new Map();
for (const f of readdirSync(dir).filter((f) => existsSync(path.join(dir, f, 'meta.json')))) {
  const m = JSON.parse(read(f, 'meta.json'));
  const base = { topic: m.topic, theory: read(f, 'theory.md'), solution: read(f, 'solution.py'), visual: m.slug };
  bank.set(m.slug, { ...base, slug: m.slug, kind: 'implement', title: m.title, difficulty: m.difficulty, points: m.points, order: m.order,
    summary: m.summary, statement: read(f, 'statement.md'), starter: read(f, 'starter.py'), related: 'debug-' + m.slug });
  bank.set('debug-' + m.slug, { ...base, slug: 'debug-' + m.slug, kind: 'debug', title: m.debug.title, difficulty: m.debug.difficulty,
    points: m.debug.points, order: m.order + 0.5, summary: m.debug.summary, statement: read(f, 'debug', 'statement.md'),
    starter: read(f, 'debug', 'starter.py'), explanation: read(f, 'debug', 'explanation.md'), related: m.slug });
}

export function dailySlug(day) {
  const slugs = [...bank.values()].sort((a, b) => a.order - b.order).map((p) => p.slug);
  return slugs[(Date.parse(day) / 864e5 * 7) % slugs.length]; // 7 is coprime with 10, so all come up before any repeats
}
