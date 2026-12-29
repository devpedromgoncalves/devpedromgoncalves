// Builds assets/stats-{light,dark}.svg from the public contribution calendar. `--check` runs the self-test.
// shortcut: reads GitHub's calendar HTML (no token needed); move to the GraphQL API if the markup changes.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert';

const USER = 'devpedromgoncalves';
const DAY = 864e5;
const iso = (time) => new Date(time).toISOString().slice(0, 10);

export function parse(html) {
  const dates = new Map(
    [...html.matchAll(/data-date="([\d-]+)" id="(contribution-day-component-[\d-]+)"/g)].map((m) => [m[2], m[1]]),
  );
  const days = new Map();
  for (const [, id, text] of html.matchAll(/<tool-tip[^>]*for="(contribution-day-component-[\d-]+)"[^>]*>([^<]*)</g)) {
    if (dates.has(id)) days.set(dates.get(id), Number(/^\s*([\d,]+)/.exec(text)?.[1].replace(/,/g, '') ?? 0));
  }
  return days;
}

export function summarize(days, today) {
  const end = Date.parse(today);
  // Oldest first: `back` shifts the whole 365-day window into the past.
  const window = (back) => Array.from({ length: 365 }, (_, i) => iso(end - (364 - i + back) * DAY));
  const current = window(0);
  const count = (date) => days.get(date) ?? 0;
  const sum = (list) => list.reduce((total, date) => total + count(date), 0);
  const best = current.reduce((top, date) => (count(date) > count(top) ? date : top), current[0]);
  return {
    total: sum(current),
    delta: sum(current) - sum(window(365)),
    recent: sum(current.slice(-30)),
    best: { date: best, count: count(best) },
    weeks: Array.from({ length: 52 }, (_, i) => {
      const week = current.slice(1 + i * 7, 8 + i * 7);
      return { start: week[0], count: sum(week) };
    }),
  };
}

const THEMES = {
  dark: { card: '#161b22', border: '#30363d', text: '#f0f6fc', muted: '#8b949e', bar: '#484f58', accent: '#58a6ff', up: '#3fb950' },
  light: { card: '#ffffff', border: '#d0d7de', text: '#1f2328', muted: '#59636e', bar: '#afb8c1', accent: '#0969da', up: '#1a7f37' },
};

const month = (date) => new Date(date).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const day = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function draw(stats, c) {
  const text = (x, y, value, fill, size, weight = 400) =>
    `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}">${value}</text>`;
  const card = (x, y, w, h) => `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="12" fill="${c.card}" stroke="${c.border}"/>`;
  const kpi = (x, label, value, hint, color = c.muted) =>
    card(x, 0, 274, 112) + text(x + 20, 32, label, c.muted, 14) + text(x + 20, 72, value, c.text, 32, 600) + text(x + 20, 96, hint, color, 12);

  const max = Math.max(1, ...stats.weeks.map((week) => week.count));
  const bars = stats.weeks
    .map((week, i) => {
      const height = week.count ? Math.max(4, Math.round((week.count / max) * 96)) : 2;
      const x = 20 + i * 15.5;
      const newMonth = i && month(week.start) !== month(stats.weeks[i - 1].start) && i < 50;
      return (
        `<rect x="${x}" y="${280 - height}" width="10" height="${height}" rx="2" fill="${week.count === max ? c.accent : c.bar}"/>` +
        (newMonth ? text(x, 300, month(week.start), c.muted, 12) : '')
      );
    })
    .join('');

  const delta = `${stats.delta >= 0 ? '+' : ''}${stats.delta} vs the 12 months before`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="846" height="316" viewBox="0 0 846 316" font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif" style="font-variant-numeric:tabular-nums">
${kpi(0, 'Contributions, last 12 months', stats.total, delta, stats.delta > 0 ? c.up : c.muted)}
${kpi(286, 'Last 30 days', stats.recent, 'contributions')}
${kpi(572, 'Best day', stats.best.count, day(stats.best.date))}
${card(0, 124, 846, 192)}${text(20, 156, 'Contributions per week', c.muted, 14)}${bars}
</svg>
`;
}

function check() {
  const html = '<td data-date="2026-01-02" id="contribution-day-component-0-1"></td><tool-tip id="t" for="contribution-day-component-0-1">1,204 contributions on January 2nd.</tool-tip>';
  assert.equal(parse(html).get('2026-01-02'), 1204);
  const stats = summarize(new Map([['2026-01-02', 5], ['2025-01-02', 2]]), '2026-01-02');
  assert.deepEqual([stats.total, stats.delta, stats.recent, stats.best.count, stats.weeks.at(-1).count], [5, 3, 5, 5, 5]);
  console.log('check ok');
}

async function main() {
  const today = iso(Date.now());
  const year = Number(today.slice(0, 4));
  const days = new Map();
  for (const y of [year - 2, year - 1, year]) {
    const response = await fetch(`https://github.com/users/${USER}/contributions?from=${y}-01-01&to=${y}-12-31`);
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${y}`);
    for (const [date, count] of parse(await response.text())) days.set(date, count);
  }
  // Fail loudly instead of publishing zeros when the markup changes.
  const missing = Array.from({ length: 730 }, (_, i) => iso(Date.parse(today) - i * DAY)).filter((date) => !days.has(date));
  if (missing.length > 2) throw new Error(`calendar incomplete: ${missing.length} days missing`);
  const stats = summarize(days, today);
  for (const [name, colors] of Object.entries(THEMES)) {
    writeFileSync(new URL(`../assets/stats-${name}.svg`, import.meta.url), draw(stats, colors));
  }
  console.log(`${stats.total} contributions, ${stats.delta} delta, ${stats.recent} in 30 days, best ${stats.best.count}`);
}

await (process.argv.includes('--check') ? check() : main());
