// Red Team Phase 9, journey 6 (browser session + database, golden): every one of the 23 heritage reports is reconciled on its own against the source records read straight from the database (not through the report code):
// row counts, totals, valued / not-valued split; the print page (English and Kannada) opens for each kind; donor names never appear. Result written to evidence/journey6-reconciliation.json.
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, as, go, mkCheck, errs, finish9, parseCsv, OUT9 } from './lib9.mjs';
const check = mkCheck('p9j6'); const b = await launch(); const eo = await as(b, 'eo', errs);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const T = 'kar-tm999001';
const dayOf = iso => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const today = dayOf(new Date().toISOString()), from = dayOf(new Date(Date.now() - 90 * 86400e3).toISOString());
const inP = iso => !!iso && dayOf(iso) >= from && dayOf(iso) <= today;
const V = await db.collection('hundi_valuables').find({ institution: T }).toArray(), issues = await db.collection('heritage_issues').find({ institution: T }).toArray();
const insp = await db.collection('heritage_inspections').find({ institution: T }).toArray(), disc = await db.collection('heritage_discrepancies').find({ institution: T }).toArray();
const inc = await db.collection('heritage_incidents').find({ institution: T }).toArray(), cov = await db.collection('heritage_coverages').find({ institution: T }).toArray(), gifts = await db.collection('heritage_gifts').find({ institution: T }).toArray();
const closed = v => ['written_off', 'disposed'].includes(v.status), known = v => v.valuation?.valueMinor, out = ['handed_over', 'issued', 'return_offered', 'lost'];
const sum = l => l.reduce((s, v) => s + (known(v) ?? 0), 0);
const hist = (v, acts) => (v.history ?? []).filter(e => (!acts || acts.includes(e.action)) && inP(e.at)).length;
const kindsOf = () => new Set(V.map(v => v.heritage?.kind ?? v.category)).size;
const open = i => i.open ?? !['closed', 'recovered'].includes(i.status);
const expected = {
  register: V.length, category: kindsOf(), deity: V.length, acquisition: V.filter(v => (v.source || v.openingNumber) && inP(v.recordedAt)).length, provenance: V.length, valuation: V.length,
  'valuation-history': V.reduce((s, v) => s + (v.valuations ?? []).filter(x => inP(x.at)).length, 0), 'awaiting-valuation': V.filter(v => !v.valuation && !closed(v)).length, custody: V.filter(v => !closed(v)).length,
  handovers: V.reduce((s, v) => s + hist(v, ['received', 'transfer_requested', 'transferred', 'transfer_cancelled']), 0), issues: issues.filter(i => inP(i.requestedAt)).length, returns: issues.filter(i => i.receipt && inP(i.receipt.at)).length,
  overdue: issues.filter(i => out.includes(i.status)).length, utilisation: null, inspections: insp.filter(i => inP(i.startedAt)).length, discrepancies: disc.filter(x => inP(x.raisedAt) || x.status !== 'closed').length,
  missing: inc.filter(i => ['loss', 'theft', 'damage'].includes(i.kind)).length, incidents: inc.filter(i => inP(i.reportedAt) || open(i)).length, restoration: V.reduce((s, v) => s + (v.restorations ?? []).length, 0),
  insurance: V.filter(v => !closed(v)).length, renewals: cov.filter(c => ['bound', 'renewed'].includes(c.status)).length,
  pending: issues.filter(x => x.status === 'requested').length + V.filter(x => x.pendingRevaluation).length + V.filter(x => x.status === 'transfer_pending').length + V.filter(x => x.status === 'awaiting_custody').length +
    V.reduce((s, v) => s + (v.restorations ?? []).filter(r => ['proposed', 'returned'].includes(r.status)).length, 0) + V.filter(x => x.hold?.kind === 'suspended').length + disc.filter(x => x.status !== 'closed').length +
    cov.filter(x => x.status === 'proposed').length + inc.filter(open).length + gifts.filter(x => x.status === 'recorded').length + issues.filter(x => x.nonRitualReason && ['requested', 'authorised', 'handed_over', 'issued'].includes(x.status)).length,
  audit: V.reduce((s, v) => s + hist(v), 0),
};
const kindsList = Object.keys(expected); const out6 = [];
const kinds = await (async () => { await go(eo, '/temple/heritage-reports'); return eo.evaluate(() => [...document.querySelectorAll('a[href*="kind="]')].map(a => new URL(a.href).searchParams.get('kind'))); })();
check('R0 the reports page lists all 23 kinds', new Set(kinds).size >= 23 && kindsList.every(k => kinds.includes(k)), JSON.stringify([...new Set(kinds)].length));
const donorNames = gifts.flatMap(g => [g.donorName, g.donor?.name]).filter(Boolean);
for (const kind of kindsList) {
  const url = `/temple/heritage-reports?kind=${kind}&from=${from}&to=${today}`;
  const csv = await eo.evaluate(async u => (await fetch(u)).text(), url + '&format=csv'); const rows = parseCsv(csv.replace(/^\ufeff/, ''));
  const hasTotal = ['register', 'valuation'].includes(kind) || /^Total/.test(rows.at(-1)?.[0] ?? '') ;
  const body = rows.length - 2 - (hasTotal ? 1 : 0); let want = expected[kind];
  if (kind === 'utilisation') { want = issues.filter(i => inP(i.requestedAt)).length; const got = rows.slice(2).reduce((s, r) => s + Number(r[1] || 0), 0); out6.push({ kind, want, got, ok: got === want }); check(`R-${kind} issues counted across rituals equal the source (${want})`, got === want, got); continue; }
  if (kind === 'category') { const got = rows.slice(2).reduce((s, r) => s + Number(r[1] || 0), 0); const ok = got === V.length && body === want; out6.push({ kind, want: V.length, got, ok }); check(`R-${kind} items across kinds = register (${V.length}); ${want} kinds`, ok, JSON.stringify({ got, body, want })); continue; }
  let ok = body === want, extra = '';
  if (kind === 'register' || kind === 'valuation') { const t = rows.at(-1).at(-1) ?? rows.at(-1).join(' '); const wantT = (sum(V) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 }); const notv = V.filter(v => known(v) === undefined).length; ok = ok && t.includes(wantT) && t.includes(`${notv} not valued`); extra = JSON.stringify({ t, wantT, notv }); }
  const bad = donorNames.find(n => csv.includes(n)); ok = ok && !bad;
  out6.push({ kind, want, got: body, ok }); check(`R-${kind} rows ${body} = source ${want}${bad ? ' (donor name leaked)' : ''}`, ok, extra + ' ' + csv.slice(0, 200));
}
// print pages, English and Kannada, open for every kind and carry their title
let okPrint = 0, okKn = 0;
for (const kind of kindsList) {
  const en = await eo.evaluate(async u => { const r = await fetch(u); return { s: r.status, t: await r.text() }; }, `/temple/heritage-reports?kind=${kind}&from=${from}&to=${today}&format=print`);
  const kn = await eo.evaluate(async u => { const r = await fetch(u); return { s: r.status, t: await r.text() }; }, `/temple/heritage-reports?kind=${kind}&from=${from}&to=${today}&format=print&lang=kn`);
  if (en.s === 200 && /<table|No records|Nothing was recorded/.test(en.t)) okPrint++; if (kn.s === 200 && /[\u0C80-\u0CFF]/.test(kn.t)) okKn++;
}
check('R-print the English print page opens for all 23 kinds', okPrint === 23, okPrint); check('R-kn the Kannada print page carries Kannada text for all 23 kinds', okKn === 23, okKn);
writeFileSync(OUT9 + 'evidence/journey6-reconciliation.json', JSON.stringify({ at: new Date().toISOString(), from, to: today, sources: { valuables: V.length, issues: issues.length, inspections: insp.length, discrepancies: disc.length, incidents: inc.length, coverages: cov.length, gifts: gifts.length }, reports: out6 }, null, 1));
await client.close(); await finish9(b, 'journey6');
