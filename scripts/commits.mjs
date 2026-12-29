// Builds assets/commits-{light,dark}.svg from the public contribution calendar. `--check` runs the self-test.
// shortcut: reads GitHub's calendar HTML (no token needed); move to the GraphQL API if the markup changes.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert';

const USER = 'devpedromgoncalves';
const DAY = 864e5;
const iso = (time) => new Date(time).toISOString().slice(0, 10);
const month = (date) => new Date(date).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toLowerCase();
const THEMES = {
  dark: { text: '#8b949e', empty: '#30363d', block: '#26a641', peak: '#39d353' },
  light: { text: '#59636e', empty: '#d0d7de', block: '#40c463', peak: '#216e39' },
};

function parse(html) {
  const dates = new Map(
    [...html.matchAll(/data-date="([\d-]+)" id="(contribution-day-component-[\d-]+)"/g)].map((m) => [m[2], m[1]]),
  );
  const days = new Map();
  for (const [, id, text] of html.matchAll(/<tool-tip[^>]*for="(contribution-day-component-[\d-]+)"[^>]*>([^<]*)</g)) {
    if (dates.has(id)) days.set(dates.get(id), Number(/^\s*([\d,]+)/.exec(text)?.[1].replace(/,/g, '') ?? 0));
  }
  return days;
}

// The last 365 days, oldest first, as a total and 52 weeks ending today.
function summarize(days, today) {
  const year = Array.from({ length: 365 }, (_, i) => iso(Date.parse(today) - (364 - i) * DAY));
  const sum = (list) => list.reduce((total, date) => total + (days.get(date) ?? 0), 0);
  return {
    total: sum(year),
    weeks: Array.from({ length: 52 }, (_, i) => {
      const week = year.slice(1 + i * 7, 8 + i * 7);
      return { start: week[0], count: sum(week) };
    }),
  };
}

// One column per week, stacked in square blocks; the best week is brighter.
function draw({ total, weeks }, c) {
  const max = Math.max(1, ...weeks.map((week) => week.count));
  const columns = weeks.map((week, i) => {
    const x = i * 16;
    const blocks = week.count ? Math.max(1, Math.round((week.count / max) * 8)) : 0;
    const column = blocks
      ? Array.from({ length: blocks }, (_, level) => `<rect x="${x}" y="${110 - level * 10}" width="12" height="8" fill="${week.count === max ? c.peak : c.block}"/>`).join('')
      : `<rect x="${x}" y="116" width="12" height="2" fill="${c.empty}"/>`;
    const newMonth = i > 0 && i < 50 && month(week.start) !== month(weeks[i - 1].start);
    return column + (newMonth ? `<text x="${x}" y="138">${month(week.start)}</text>` : '');
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="846" height="144" viewBox="0 0 846 144" shape-rendering="crispEdges" font-family="ui-monospace,SFMono-Regular,Consolas,Menlo,monospace" font-size="12" fill="${c.text}">
<text x="0" y="14">${total} contributions in the last 12 months</text>
${columns.join('\n')}
</svg>
`;
}

function check() {
  const html = '<td data-date="2026-01-02" id="contribution-day-component-0-1"></td><tool-tip for="contribution-day-component-0-1">1,204 contributions on January 2nd.</tool-tip>';
  assert.equal(parse(html).get('2026-01-02'), 1204);
  const stats = summarize(new Map([['2026-01-02', 5], ['2024-01-02', 9]]), '2026-01-02');
  assert.deepEqual([stats.total, stats.weeks.length, stats.weeks.at(-1).count], [5, 52, 5]);
  console.log('check ok');
}

async function main() {
  const today = iso(Date.now());
  const year = Number(today.slice(0, 4));
  const days = new Map();
  for (const y of [year - 1, year]) {
    const response = await fetch(`https://github.com/users/${USER}/contributions?from=${y}-01-01&to=${y}-12-31`);
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${y}`);
    for (const [date, count] of parse(await response.text())) days.set(date, count);
  }
  // Fail loudly instead of publishing zeros when the markup changes.
  const missing = Array.from({ length: 365 }, (_, i) => iso(Date.parse(today) - i * DAY)).filter((date) => !days.has(date));
  if (missing.length > 2) throw new Error(`calendar incomplete: ${missing.length} days missing`);
  const stats = summarize(days, today);
  for (const [name, colors] of Object.entries(THEMES)) {
    writeFileSync(new URL(`../assets/commits-${name}.svg`, import.meta.url), draw(stats, colors));
  }
  console.log(`${stats.total} contributions`);
}

await (process.argv.includes('--check') ? check() : main());
