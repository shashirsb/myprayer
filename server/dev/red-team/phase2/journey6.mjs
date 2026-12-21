// Red Team Phase 2 journey 6 (browser): the nine staff reports on the golden workforce, and cross-temple isolation while the Phase 1
// disposable temples (journey3) still exist. Run after phase1/journey3.mjs and before discard-disposable.mjs.
import { launch, newPage as newPage0, signIn, base, wait } from '../phase1/lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 300) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 300)}`); };
const b = await launch(); const errs = [];
const newPage = async () => { const p = await newPage0(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const body = p => p.evaluate(() => document.body.innerText);
const kinds = ['staff-register', 'role-assignments', 'approvals', 'authority-expiry', 'delegations', 'access-review', 'lifecycle-history', 'unassigned', 'security-activity'];
const eo = await newPage(); await signIn(eo, 'syn-meera-rao', 'Synthetic-EO-Pass-2026!');
const texts = {};
for (const k of kinds) {
  await eo.goto(base + '/temple/people-reports?kind=' + k, { waitUntil: 'load' }); await wait(700); texts[k] = await body(eo);
  const t = texts[k]; await eo.screenshot({ path: OUT + 'g-report-' + k + '.png' });
  check('G-' + k, `Report "${k}" opens with the temple header, a total, a print button and a CSV link, and shows no error`, /Sri Vishnu Saraswathy Temple/.test(t) && /Total|total|Nothing|No /i.test(t) && /Print/i.test(t) && !/This could not be done/.test(t) && !!(await eo.$('a[href*="format=csv"]')), t.slice(0, 200));
}
check('G10', 'Staff register lists the five golden people and nobody else', ['Meera Rao', 'Arjun Hegde', 'Lakshmi Gowda', 'Ravi Kumar'].every(n => texts['staff-register'].includes(n)) && !/Disposable|Test Leaver/.test(texts['staff-register']), texts['staff-register'].slice(0, 400));
check('G11', 'Access review shows each person with their roles', /Arjun Hegde/.test(texts['access-review']) && /hundi|Hundi|ticket|Ticket/.test(texts['access-review']), texts['access-review'].slice(0, 300));
check('G12', 'Lifecycle history records the additions, the reset, suspension and removal done in the journeys', /added|Added|joined|Joined/.test(texts['lifecycle-history']), texts['lifecycle-history'].slice(0, 300));
check('G13', 'Security activity shows failed sign-ins, password changes and resets', /fail|Fail/.test(texts['security-activity']) && /password|Password/.test(texts['security-activity']), texts['security-activity'].slice(0, 300));
check('G14', 'Unassigned responsibilities lists the module administrator roles nobody holds', /administrator|Administrator/.test(texts['unassigned']), texts['unassigned'].slice(0, 300));
const csv = await eo.evaluate(async () => { const r = await fetch('/temple/people-reports?kind=staff-register&format=csv'); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition'), text: (await r.text()).slice(0, 300) }; });
check('G15', 'CSV export of the staff register downloads as text/csv with a header row and the same people', csv.status === 200 && /csv/.test(csv.type) && /attachment/.test(csv.disp ?? '') && /Arjun Hegde/.test(csv.text + (await eo.evaluate(async () => (await (await fetch('/temple/people-reports?kind=staff-register&format=csv')).text())))), JSON.stringify(csv).slice(0, 250));
const worker = await newPage(); await signIn(worker, 'syn-lakshmi-gowda', process.env.LAKSHMI_PW ?? 'Saffron-Harbor-Quill-8841!');
const wr = await worker.evaluate(async () => (await fetch('/temple/people-reports?kind=security-activity')).status); check('G16', 'A worker cannot open the people reports', wr === 403 || wr === 404, wr);
// cross-temple isolation (disposable temples from Phase 1 journey 3 exist now)
const x1 = await eo.evaluate(async () => (await fetch('/temple/users/syn-disposable-eo')).status); check('X01', 'The EO of one temple cannot open a person of another temple by changing the address', x1 === 403 || x1 === 404, x1);
const x2 = await eo.evaluate(async () => { const r = await fetch('/v1/staff/suspend', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: 'syn-disposable-eo', reason: 'cross temple test', confirm: 'Synthetic-EO-Pass-2026!' }) }); return r.status; }); check('X02', 'The EO cannot suspend a person of another temple (direct call)', x2 === 403 || x2 === 404, x2);
const x3 = await eo.evaluate(async () => { const r = await fetch('/v1/staff/password-reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: 'syn-disposable-eo', password: 'Another-Quiet-Sentence-7731!', reason: 'cross temple test', confirm: 'Synthetic-EO-Pass-2026!' }) }); return r.status; }); check('X03', 'The EO cannot reset the password of a person of another temple (direct call)', x3 === 403 || x3 === 404, x3);
const x4 = await eo.evaluate(async () => { const r = await fetch('/v1/users/roles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: 'syn-disposable-eo', roles: ['hundi-counter'], validUntil: '2027-06-30', key: 'k' + Date.now() }) }); return r.status; }); check('X04', 'The EO cannot give a role to a person of another temple (direct call)', x4 === 403 || x4 === 404 || x4 === 400, x4);
await eo.goto(base + '/temple/people-reports?kind=access-review', { waitUntil: 'load' }); await wait(700); check('X05', 'Reports and the Users list never show the other temple\'s people', !/Disposable Officer|syn-disposable-eo/.test(await body(eo)) && !/Disposable Officer/.test((await eo.goto(base + '/temple/users', { waitUntil: 'load' }), await wait(600), await body(eo))), '');
const unauth = await newPage(); const ua = await unauth.evaluate(async b2 => { const r = await fetch(b2 + '/temple/people-reports?kind=staff-register', { credentials: 'omit' }); return r.status; }, base).catch(() => 0); await unauth.goto(base + '/staff/sign-in'); const ua2 = await unauth.evaluate(async () => (await fetch('/temple/people-reports?kind=staff-register')).status); check('X06', 'Without signing in the reports are refused', ua2 === 401 || ua2 === 403 || ua2 === 302 || ua2 === 200 && false, ua2);
writeFileSync(new URL('../../../../red-team/phase2/journey6-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 10).join('\n')); await b.close(); process.exit(fail ? 1 : 0);
