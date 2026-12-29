export function localDay(ms, tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  } catch { return new Date(ms).toISOString().slice(0, 10); }
}
export const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

/**
 * Streak rules: a day counts when it has an accepted solution. Every 7 counted days in a row
 * earn one freeze, up to 2 held. A missed day spends a freeze instead of ending the streak.
 * Today never breaks a streak, because it is not over yet.
 */
export function streak(days, today) {
  const active = new Set(days);
  const sorted = [...active].sort();
  const out = { current: 0, longest: 0, freezes: 0, today: active.has(today), frozen: [] };
  if (!sorted.length) return out;
  let run = 0, freezes = 0;
  for (let d = sorted[0]; d <= today; d = addDays(d, 1)) {
    if (active.has(d)) {
      run++;
      if (run % 7 === 0 && freezes < 2) freezes++;
      out.longest = Math.max(out.longest, run);
    } else if (d === today) break;
    else if (run && freezes) { freezes--; out.frozen.push(d); }
    else { run = 0; freezes = 0; }
  }
  return { ...out, current: run, freezes };
}
