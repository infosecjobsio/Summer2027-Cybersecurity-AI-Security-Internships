// Rebuilds README.md from two public lists (https://infosecjobs.io/lists/internships.json and new-grad.json) once a day.
// No dependencies. State lives in data/ so a job that leaves the list is kept a few days, struck through
// and marked Closed, instead of vanishing. A failed or empty fetch changes nothing.
import { readFile, writeFile, rename } from 'node:fs/promises';

export const CLOSED_KEEP_DAYS = 5;
const DAY = 864e5;
const BASE = 'https://infosecjobs.io';
const JOB_URL = /^https:\/\/infosecjobs\.io\/jobs\/[a-z0-9-]{1,160}$/;
const SLUG = /^[a-z0-9-]{1,160}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Another season named in the title, with no summer: left off a summer list ("Spring 2027 Co-op").
const OTHER_SEASON = /\b(?:spring|fall|autumn|winter)\b/i;
const SUMMER = /\bsummer\b/i;
// Only titles about security work. The site's list also carries general AI, data and audit jobs.
const SECURITY = /cyber|secur|\bsoc\b|\biam\b|identity (?:&|and) access|vulnerab|threat|privacy|red team|pen(?:etration)? ?test|forensic|\bgrc\b|malware|anti-cheat|incident response/i;
// "Defence & Security" as a business unit, not the job.
const NOT_SECURITY = /\brf engineer|defen[cs]e (?:&|and) security|\bsafety and security\b|security guard|security officer/i;
export const onTopic = title => SECURITY.test(title) && !NOT_SECURITY.test(title);

export const LISTS = Object.freeze({
  internships: { keep: j => onTopic(j.title) && !(OTHER_SEASON.test(j.title) && !SUMMER.test(j.title)) },
  'new-grad': { keep: j => onTopic(j.title) },
});

/** Text safe inside a Markdown table cell: no markup, links, HTML or pipes survive. */
export function cell(v, max = 120) {
  const s = Array.from(String(v ?? '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, max)
    .join('');
  return s.replace(/[\\`*_{}[\]()<>#+!|~^&@:]/g, c => `\\${c}`) || ' ';
}

/** The rows a fetched document gives, checked field by field; anything off is dropped. */
export function cleanRows(doc, keep = () => true) {
  const jobs = Array.isArray(doc?.jobs) ? doc.jobs.slice(0, 2000) : [];
  const out = [];
  for (const j of jobs) {
    if (!j || !SLUG.test(String(j.id)) || !JOB_URL.test(String(j.url)) || !j.url.endsWith(`/${j.id}`)) continue;
    if (typeof j.company !== 'string' || typeof j.title !== 'string' || !j.company.trim() || !j.title.trim()) continue;
    const row = { id: j.id, company: j.company, title: j.title, location: typeof j.location === 'string' ? j.location : '', url: j.url, posted: DATE.test(String(j.posted)) ? j.posted : null };
    if (keep(row)) out.push(row);
  }
  return out;
}

/** New state: open rows from today's list, rows that left it marked closed (kept CLOSED_KEEP_DAYS days). */
export function merge(prev, rows, today) {
  const open = new Map(rows.map(r => [r.id, r]));
  const out = rows.map(r => ({ ...r, closed: null }));
  for (const p of Array.isArray(prev) ? prev : []) {
    if (!p || open.has(p.id)) continue;
    const closed = p.closed && DATE.test(p.closed) ? p.closed : today;
    if (Date.parse(today) - Date.parse(closed) < CLOSED_KEEP_DAYS * DAY) out.push({ ...p, closed });
  }
  const t = r => (r.posted ? Date.parse(r.posted) : 0);
  return out.sort((a, b) => (Boolean(a.closed) - Boolean(b.closed)) || t(b) - t(a));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => (d && DATE.test(d) ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : ' ');

/**
 * A row's Apply link: the site's short job link (https://infosecjobs.io/j/<code>/gh), which adds the GitHub list
 * tags on the server, so no long tagged link shows anywhere. A job id without the six-character code keeps the
 * plain job page link.
 */
export function applyLink(r) {
  const code = /-([0-9a-f]{6})$/.exec(String(r?.id ?? ''))?.[1];
  return code ? `${BASE}/j/${code}/gh` : r.url;
}

const HEAD = ['| Company | Job | Location | Apply | Added |', '| --- | --- | --- | --- | --- |'];

function table(state) {
  const lines = [...HEAD];
  for (const r of state) {
    const job = r.closed ? `~~${cell(r.title, 200)}~~` : cell(r.title, 200);
    const apply = r.closed ? 'Closed' : `[Apply](${applyLink(r)})`;
    lines.push(`| ${cell(r.company)} | ${job} | ${cell(r.location)} | ${apply} | ${day(r.posted)} |`);
  }
  if (!state.length) lines.push('| No open jobs right now | | | | |');
  return lines;
}

/** The README: who it's for, internships, then new grad jobs. No totals anywhere. */
export function readme(states, today) {
  return [
    '# Summer 2027 Cybersecurity and AI Security Internships',
    '',
    '**Security internships and new grad jobs, checked every day.** For students and people finishing school who want a first job in security. Security titles only, so you don\u2019t have to scroll past software and data science jobs.',
    '',
    `Last updated ${day(today)}, ${today.slice(0, 4)}. Jump to [internships](#internships) or [new grad jobs](#new-grad-jobs).`,
    '',
    '## How to use this list',
    '',
    '- **Newest first:** by the day we added the job. Apply early, because many internships close once enough people apply.',
    '- **Struck through:** the job closed in the last few days.',
    `- **New ones by email:** sign up at [infosecjobs.io](${BASE}).`,
    '- **Something wrong?** [Open an issue](../../issues) with the company and the job title.',
    '',
    '## Internships',
    '',
    ...table(states.internships),
    '',
    '## New grad jobs',
    '',
    'Full-time security jobs open to recent graduates and early career hires.',
    '',
    ...table(states['new-grad']),
    '',
    '## Get ready for the interview',
    '',
    'Our [free Security+ guide](https://github.com/infosecjobsio/Free-Security-Plus-SY0-801-Study-Guide) has 24 short labs. Reading a sign-in log and finding the attack is a good story to bring to an interview.',
    '',
    '---',
    '',
    `Built every day from [infosecjobs.io](${BASE}). Each link opens the job there with the employer\u2019s own apply link.`,
    '',
  ].join('\n');
}

async function rowsFor(list) {
  const res = await fetch(`${BASE}/lists/${list}.json`, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${list} fetch failed: ${res.status}`);
  const text = await res.text();
  if (text.length > 5e6) throw new Error(`${list} too large`);
  return cleanRows(JSON.parse(text), LISTS[list].keep);
}

const FILES = Object.freeze({ internships: 'data/jobs.json', 'new-grad': 'data/new-grad.json' });

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const states = {};
  for (const [list, file] of Object.entries(FILES)) {
    let prev = [];
    try {
      prev = JSON.parse(await readFile(file, 'utf8')).filter(p => p && onTopic(String(p.title)));
    } catch {}
    const rows = await rowsFor(list);
    // An empty list after a full one is more likely a bad day upstream than every job closing at once.
    if (!rows.length && prev.filter(p => !p.closed).length > 5) return console.log(`Empty ${list} list today; nothing changed.`);
    states[list] = merge(prev, rows, today);
  }
  for (const [list, file] of Object.entries(FILES)) {
    await writeFile(`${file}.tmp`, `${JSON.stringify(states[list], null, 1)}\n`);
    await rename(`${file}.tmp`, file);
  }
  await writeFile('README.md.tmp', readme(states, today));
  await rename('README.md.tmp', 'README.md');
  console.log('README rebuilt.');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exitCode = 1; });
