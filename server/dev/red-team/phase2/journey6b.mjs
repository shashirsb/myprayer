// Red Team Phase 2 journey 6b (browser): the people reports against the workforce records, rendered to real PDFs and read back as text.
// Checks each report's lines against the people in the database, the CSV download, the empty state and the actionable Unassigned list.
import { MongoClient } from 'mongodb';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch, newPage, signIn, base, wait } from '../phase1/lib.mjs';
const OUT = new URL('../../../../red-team/phase2/', import.meta.url).pathname; mkdirSync(OUT + 'shots/', { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 400) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 400)}`); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = []; const eo = await newPage(b, errs); eo.on('dialog', d => d.accept().catch(() => {}));
const s = await signIn(eo, 'syn-meera-rao', 'Synthetic-EO-Pass-2026!'); check('R00', 'The EO signs in', /\/temple/.test(s.url), JSON.stringify(s));
const people = await db.collection('staff_accounts').find({ homeInstitution: 'kar-tm999001' }).toArray();
const kinds = await (async () => { await eo.goto(base + '/temple/people-reports', { waitUntil: 'load' }); await wait(900); return eo.evaluate(() => [...document.querySelectorAll('a.chip')].map(a => new URL(a.href).searchParams.get('kind'))); })();
check('R01', 'The nine reports are offered', kinds.length === 9, kinds.join(','));
const pdfText = async kind => { await eo.goto(base + '/temple/people-reports?kind=' + kind + '&format=print', { waitUntil: 'load' }); await wait(900);
  const f = `/tmp/rep-${kind}.pdf`; writeFileSync(f, await eo.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }));
  return { pdf: execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }), pages: Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f], { encoding: 'utf8' }))?.[1] ?? 0), lines: await eo.evaluate(() => document.querySelectorAll('tbody tr').length) }; };
const reg = await pdfText('staff-register');
check('R02', 'Register PDF carries the heading, temple name and every person once', /Staff register/i.test(reg.pdf) && reg.pdf.includes('Sri Vishnu Saraswathy Temple') && people.every(p => reg.pdf.includes(p.displayName)) && reg.lines === people.length, `${reg.lines} vs ${people.length}`);
check('R03', 'Register PDF is a clean A4 document: only the report (no menus), footer with page numbers', reg.pages >= 1 && !/Org chart|How it works|Menu/.test(reg.pdf) && /page 1 of \d+/.test(reg.pdf), reg.pdf.slice(0, 400));
await eo.goto(base + '/temple/people-reports?kind=staff-register&format=print', { waitUntil: 'load' }); await eo.screenshot({ path: OUT + 'shots/r06b-register.png' });
// role assignments: one line per role seat, ended seats kept
const seats = people.flatMap(p => p.assignments);
const ra = await pdfText('role-assignments'); check('R04', 'Role assignments list every seat, ended ones included', ra.lines === seats.length, `${ra.lines} vs ${seats.length}`);
// multi-role: Arjun holds three roles but is one person
const ra2 = await eo.evaluate(() => [...document.querySelectorAll('tbody tr')].filter(r => r.innerText.includes('Arjun Hegde')).length);
const arjun = people.find(p => p.id === 'syn-arjun-hegde'); check('R05', 'A person with several roles is one line in the register and one line per role in assignments', ra2 === arjun.assignments.length, `${ra2} vs ${arjun.assignments.length}`);
// unassigned: actionable
const un = await pdfText('unassigned'); await eo.goto(base + '/temple/people-reports?kind=unassigned', { waitUntil: 'load' }); await wait(700); const links = await eo.evaluate(() => [...document.querySelectorAll('[data-people-report] tbody a')].map(a => a.getAttribute('href')));
check('R06', 'Unassigned responsibilities lists roles nobody holds, with links to give each one to someone', (un.lines > 0 && links.includes('/temple/users') && links.includes('/temple/users/new')) || (un.lines === 0 && /Every module administrator role is held/.test(await eo.evaluate(() => document.body.innerText))), links.join(','));
await eo.screenshot({ path: OUT + 'shots/r06b-unassigned.png' });
// cross-temple isolation and CSV
const csv = await eo.evaluate(async () => { const r = await fetch('/temple/people-reports?kind=staff-register&format=csv'); return { status: r.status, type: r.headers.get('content-type'), bom: [...new Uint8Array(await r.clone().arrayBuffer()).slice(0, 3)].join(','), text: await r.text() }; });
check('R07', 'CSV download works, starts with a byte-order mark and lists the same people', csv.status === 200 && csv.bom === '239,187,191' && people.every(p => csv.text.includes(p.displayName)), csv.type);
const others = await db.collection('staff_accounts').find({ homeInstitution: { $ne: 'kar-tm999001' } }).toArray();
let leaked = []; for (const k of kinds) { const t = (await pdfText(k)).pdf; for (const o of others) if (t.includes(o.displayName)) leaked.push(k + ':' + o.displayName); }
check('R08', 'No report shows a person of another temple', leaked.length === 0, leaked.join(','));
// every report prints, with a footer and no browser errors
let bad = []; for (const k of kinds) { const r = await pdfText(k); if (!/page \d+ of \d+/.test(r.pdf) || r.pages < 1) bad.push(k); }
check('R09', 'All nine reports render to PDF with the footer', bad.length === 0, bad.join(','));
// a person of the wrong role cannot read reports
const worker = await newPage(b, errs); const ws = await signIn(worker, 'syn-ravi-kumar', 'Tamarind-Ridge-Echo-2275!');
const wr = await worker.goto(base + '/temple/people-reports', { waitUntil: 'load' }); check('R10', 'A worker cannot open the reports', wr.status() >= 400 || !/People reports/.test(await worker.evaluate(() => document.body.innerText)), ws.url);
writeFileSync(OUT + 'journey6b-report.json', JSON.stringify({ pass, fail, log, errors: errs.slice(0, 20) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);
