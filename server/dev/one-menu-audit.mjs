#!/usr/bin/env node
// OM-1 permission audit (development only, read-only GETs plus sign-in / job choice).
// For every synthetic person, compares what the joined server shows (one menu for all jobs) with the union of what a
// second server started with MYPRAYER_JOIN_SEATS=0 shows for each of their jobs alone. Reports, per person and place:
//   - menu pages or page actions the joined view LOST (missing permission),
//   - menu pages or page actions the joined view GAINED that no single job had (extra permission),
//   - the permission union check (/v1/session active.permissions).
// Usage: node dev/one-menu-audit.mjs --joined http://127.0.0.1:8090 --single http://127.0.0.1:8099 --origin https://localhost:9443 \
//          [--logins syn-a,syn-b] [--out /tmp/one-menu-audit.json]
// Without --logins it reads every enabled synthetic account from MONGODB_URI / MONGODB_DB.
import { writeFile } from 'node:fs/promises';

const arg = name => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : undefined; };
const joinedBase = arg('joined') ?? 'http://127.0.0.1:8090';
const singleBase = arg('single') ?? 'http://127.0.0.1:8099';
const origin = arg('origin') ?? 'https://localhost:9443';
const out = arg('out') ?? '/tmp/one-menu-audit.json';

async function logins() {
  const given = arg('logins');
  if (given) return given.split(',').map(s => s.trim()).filter(Boolean);
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const rows = await client.db(process.env.MONGODB_DB).collection('staff_accounts').find({ synthetic: true, enabled: { $ne: false } }, { projection: { staffLogin: 1 } }).toArray();
  await client.close();
  return rows.map(r => r.staffLogin).filter(l => /^syn-/.test(l ?? '')).sort();
}

function client(base) {
  const jar = new Map();
  const headers = () => ({ cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '), origin, 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' });
  const keep = res => { for (const c of res.headers.getSetCookie?.() ?? []) { const [pair] = c.split(';'); const i = pair.indexOf('='); const k = pair.slice(0, i), v = pair.slice(i + 1); if (v) jar.set(k, v); else jar.delete(k); } };
  return {
    async get(path, accept = 'text/html') { const res = await fetch(base + path, { headers: { ...headers(), accept }, redirect: 'manual' }); keep(res); return { status: res.status, location: res.headers.get('location'), body: await res.text() }; },
    async post(path, body) { const res = await fetch(base + path, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) }); keep(res); const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; } return { status: res.status, json }; },
  };
}

const norm = s => s.replace(/&amp;/g, '&').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/\d+/g, '#').trim();
function sidebar(html) {
  const start = html.indexOf('id="sidebar"'); if (start < 0) return [];
  const end = html.indexOf('</nav>', start);
  return [...html.slice(start, end).matchAll(/href="([^"#]+)"/g)].map(m => m[1].replace(/&amp;/g, '&')).filter(h => /^\/(temple|ministry)/.test(h));
}
function tokens(html) {
  const main = html.slice(Math.max(0, html.indexOf('</nav>')));
  const set = new Set();
  for (const m of main.matchAll(/data-form="([^"]+)"/g)) set.add('form ' + m[1]);
  for (const m of main.matchAll(/<form[^>]*action="([^"]+)"/g)) set.add('action ' + m[1].replace(/&amp;/g, '&'));
  for (const m of main.matchAll(/data-action="([^"]+)"/g)) set.add('data-action ' + m[1]);
  for (const m of main.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) { const t = norm(m[1]); if (t) set.add('button ' + t); }
  for (const m of main.matchAll(/href="(\/(?:temple|ministry)[^"#]*)"/g)) set.add('link ' + m[1].replace(/&amp;/g, '&').replace(/\d{6,}/g, '#'));
  return set;
}

async function signIn(c, login) {
  const r = await c.post('/v1/dev/sign-in', { login });
  if (r.status !== 200) throw new Error('sign-in ' + login + ' ' + r.status + ' ' + JSON.stringify(r.json));
  return r.json;
}
async function profile(c) { const r = await c.get('/v1/session', 'application/json'); return JSON.parse(r.body); }
async function choose(c, id) { const r = await c.post('/v1/assignment', { assignment: id }); if (r.status !== 200) throw new Error('choose ' + id + ' ' + r.status + ' ' + JSON.stringify(r.json)); }
async function look(c, home, pages) {
  const h = await c.get(home);
  const view = { home: h.status, menu: sidebar(h.body), pages: {} };
  for (const p of pages ?? view.menu) {
    const r = await c.get(p);
    view.pages[p] = { status: r.status, tokens: r.status === 200 ? [...tokens(r.body)] : [] };
  }
  return view;
}

const report = [];
for (const login of await logins()) {
  const person = { login, places: [], error: undefined };
  try {
    const joined = client(joinedBase);
    const first = await signIn(joined, login);
    let prof = await profile(joined);
    const places = prof.places?.length ? prof.places : (prof.active ? [prof.active] : []);
    for (const place of places) {
      if (first.needsAssignment || places.length > 1) { await choose(joined, place.id); prof = await profile(joined); }
      const home = prof.active.workspace === 'ministry' ? '/ministry' : '/temple';
      const jobs = prof.assignments.filter(a => prof.seatIds.includes(a.id)).map(a => ({ id: a.id, role: a.role, station: a.station }));
      // Each job alone, on the server that does not join.
      const singles = [];
      const single = client(singleBase);
      await signIn(single, login);
      for (const job of jobs) {
        await choose(single, job.id);
        const sp = await profile(single);
        const v = await look(single, home);
        singles.push({ job, permissions: sp.active?.permissions ?? [], ...v });
      }
      const unionMenu = [...new Set(singles.flatMap(s => s.menu))];
      // Every single job looks at every page any of them has, so "extra" is never a page another job could open without a link.
      for (const s of singles) for (const p of unionMenu) if (!(p in s.pages)) { const r = await single.get(p); s.pages[p] = { status: r.status, tokens: r.status === 200 ? [...tokens(r.body)] : [] }; }
      const j = await look(joined, home);
      for (const p of unionMenu) if (!(p in j.pages)) { const r = await joined.get(p); j.pages[p] = { status: r.status, tokens: r.status === 200 ? [...tokens(r.body)] : [] }; }
      const union = new Set(singles.flatMap(s => s.permissions));
      const jp = new Set(prof.active?.permissions ?? []);
      const pages = {};
      for (const p of new Set([...unionMenu, ...j.menu])) {
        const okSingle = singles.some(s => s.pages[p]?.status === 200);
        const sTok = new Set(singles.flatMap(s => s.pages[p]?.tokens ?? []));
        const jTok = new Set(j.pages[p]?.tokens ?? []);
        const lost = [...sTok].filter(t => !jTok.has(t)), gained = [...jTok].filter(t => !sTok.has(t));
        if (lost.length || gained.length || okSingle !== (j.pages[p]?.status === 200))
          pages[p] = { joinedStatus: j.pages[p]?.status, singleStatus: okSingle ? 200 : singles.map(s => s.pages[p]?.status), lost, gained, by: singles.filter(s => s.pages[p]?.status === 200).map(s => s.job.role) };
      }
      person.places.push({
        place: place.institution ?? place.id, jobs: jobs.map(x => x.role + (x.station ? '@' + x.station : '')),
        menu: { joined: j.menu.length, union: unionMenu.length, lost: unionMenu.filter(p => !j.menu.includes(p)), gained: j.menu.filter(p => !unionMenu.includes(p)) },
        permissions: { joined: jp.size, union: union.size, lost: [...union].filter(x => !jp.has(x)), gained: [...jp].filter(x => !union.has(x)) },
        pages,
      });
    }
  } catch (e) { person.error = String(e?.message ?? e); }
  report.push(person);
  const p = person.places.map(x => `${x.jobs.length} jobs, menu ${x.menu.joined}/${x.menu.union} lost ${x.menu.lost.length} gained ${x.menu.gained.length}, perms lost ${x.permissions.lost.length} gained ${x.permissions.gained.length}, pages differing ${Object.keys(x.pages).length}`).join(' | ');
  console.log(login.padEnd(36), person.error ? 'ERROR ' + person.error : p);
}
await writeFile(out, JSON.stringify(report, null, 2));
console.log('written', out);
