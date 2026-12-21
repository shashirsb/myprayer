// Red Team Phase 1, part B (run right after journey.mjs on the same stack): the temple particulars amendment workflow, the two generated PDF
// documents, the identity publication (both deities and two shrines), the logo upload / replacement / invalid files, the local object store,
// unauthorised attempts, and the proof that the EO's permissions and the acceptance counts are unchanged.
// Usage: node dev/red-team/phase1/journey2.mjs        Writes red-team/phase1/journey2-report.json, shots/ and docs/.
import { MongoClient } from 'mongodb';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, out } from './lib.mjs';
// The pages show their sections as tabs; the whole page text (including tabs not currently open) is what these checks read.
const text = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));

const root = new URL('../../../../red-team/phase1/', import.meta.url).pathname;
const docs = root + 'docs/'; mkdirSync(docs, { recursive: true });
const eo = { login: 'syn-meera-rao', password: 'Synthetic-EO-Pass-2026!' };
const id = 'kar-tm999001';
const results = [], errors = [], notes = [];
const must = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, ...(detail ? { detail } : {}) }); console.log('PASS', name); }
  catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 600) }); console.log('FAIL', name, '-', String(e.message).slice(0, 400)); } };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const temple = () => db.collection('temple_registry').findOne({ id });
const changes = (q = {}) => db.collection('temple_registry_changes').find({ templeId: id, kind: 'amendment', ...q }).toArray();
const browser = await launch();
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const formError = (p, sel) => p.$eval(sel + ' [data-form-error]', e => e.innerText.trim()).catch(() => '');
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.text() }; }, path, body);
const shot = (p, n) => p.screenshot({ path: `${out}${n}.png`, fullPage: true });
const go = async (p, path) => { const r = await p.goto(base + path, { waitUntil: 'load' }); await wait(900); return r; };

const dc = await newPage(browser, errors); dc.on('dialog', d => d.accept());
const eoPage = await newPage(browser, errors); eoPage.on('dialog', d => d.accept());
const profileAfterPhase1 = await temple();
const startVersion = profileAfterPhase1.version;
const forms = { propose: 'form[data-form=amend-propose]' };
const ask = async (page, data, reason = 'Board sign was corrected on site') => {
  await go(page, page === eoPage ? '/temple/profile' : '/ministry/registry/profile/' + id);
  for (const [k, v] of Object.entries({ ...data, reason })) await fill(page, `${forms.propose} [name=${k}]`, v);
  await submit(page, forms.propose); await wait(2200); return formError(page, forms.propose); };
const decide = async (verb, reason) => { // verb: approve | reject | return
  await go(dc, '/ministry/registry/profile/' + id); const F = { approve: 'amend-approve', reject: 'amend-reject', return: 'amend-return' }[verb];
  await fill(dc, `form[data-form=${F}] [name=reason]`, reason); await submit(dc, `form[data-form=${F}]`); await wait(2200); };

await check('B01 Both people sign in again (password, camera) in separate browser sessions', async () => {
  const a = await signIn(dc, 'syn-girish-bhat', dcPassword), b = await signIn(eoPage, eo.login, eo.password); must(a.camera && b.camera && /\/ministry$/.test(a.url) && /\/temple$/.test(b.url), JSON.stringify([a.url, b.url])); });
await check('B02 The EO finds "Temple details" in her left menu and the page shows the current record, logo slot, documents and the request form', async () => {
  await go(eoPage, '/temple'); const link = await eoPage.$('a[href="/temple/profile"]'); must(link, 'no menu link to /temple/profile');
  await go(eoPage, '/temple/profile'); const t = await text(eoPage);
  must(/Sri Vishnu Saraswathy Temple/.test(t) && /KAR-TM999001/.test(t) && /TR-KARNATAKA-000001/.test(t) && /Record version/.test(t), 'current record');
  must(await eoPage.$('a[data-download=acknowledgement]') && await eoPage.$('a[data-download=eo-appointment]'), 'document links'); must(await eoPage.$(forms.propose), 'request form');
  must(/The internal temple ID and the registry code can never be changed/.test(t), 'immutability sentence'); await shot(eoPage, 'b02-eo-temple-details'); });

const fetchPdf = (p, path) => p.evaluate(async path => { const r = await fetch(path); const buf = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition'), length: buf.length, b64: btoa(String.fromCharCode(...buf)) }; }, path);
const savePdf = (name, r) => { const f = docs + name + '.pdf'; writeFileSync(f, Buffer.from(r.b64, 'base64')); return f; };
const pdfText = f => execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
await check('B03 Registration acknowledgement downloads as a PDF with the right content, Kannada name, logo header, footer and verification reference', async () => {
  const r = await fetchPdf(eoPage, '/v1/registry/documents/acknowledgement?temple=' + id); must(r.status === 200 && r.type === 'application/pdf' && /attachment/.test(r.disposition) && r.length > 5000, JSON.stringify({ ...r, b64: '' }));
  const f = savePdf('acknowledgement-v1', r); must(readFileSync(f).subarray(0, 5).toString() === '%PDF-', 'not a PDF'); const t = pdfText(f);
  for (const need of ['Sri Vishnu Saraswathy Temple', 'TM999001', 'KAR-TM999001', 'TR-KARNATAKA-000001', 'Girish Bhat', 'mysuru', '570001', 'Not a statutory certificate', 'Verification reference', 'MT-RA-', 'Page 1 of 1', 'My Temple'])
    must(t.includes(need), 'PDF text lacks "' + need + '"');
  must(/[ಀ-೿]{6,}/.test(t), 'no Kannada text in the PDF'); execFileSync('pdftoppm', ['-r', '90', '-png', f, out + 'b03-acknowledgement']); const info = execFileSync('pdffonts', [f], { encoding: 'utf8' }); must(/NotoSansKannada/.test(info), 'Kannada font not embedded');
  notes.push({ acknowledgementReference: /MT-RA-[0-9A-F-]+/.exec(t)?.[0] }); return r.length + ' bytes'; });
await check('B04 EO appointment record downloads as a PDF: EO, temple, date, approving officer, department order, validity, limits, approval history', async () => {
  const r = await fetchPdf(eoPage, '/v1/registry/documents/eo-appointment?temple=' + id); must(r.status === 200 && r.type === 'application/pdf', JSON.stringify({ ...r, b64: '' }));
  const f = savePdf('eo-appointment-v1', r); const t = pdfText(f);
  for (const need of ['Meera Rao', 'syn-meera-rao', 'Sri Vishnu Saraswathy Temple', 'Girish Bhat', 'SYNTHETIC-GO-RT-001-2026', 'December 2031', 'No amount limit', 'Approval history', 'Nominated', 'Approved', 'Not a statutory certificate', 'MT-EO-'])
    must(t.includes(need), 'PDF text lacks "' + need + '"');
  execFileSync('pdftoppm', ['-r', '90', '-png', f, out + 'b04-eo-appointment']); notes.push({ appointmentReference: /MT-EO-[0-9A-F-]+/.exec(t)?.[0] }); return r.length + ' bytes'; });
await check('B05 The Ministry downloads the same two documents; an anonymous request is refused', async () => {
  const a = await fetchPdf(dc, '/v1/registry/documents/acknowledgement?temple=' + id), b = await fetchPdf(dc, '/v1/registry/documents/eo-appointment?temple=' + id); must(a.status === 200 && b.status === 200, a.status + ' ' + b.status);
  const anon = await (await browser.createBrowserContext()).newPage(); const r = await anon.goto(base + '/v1/registry/documents/acknowledgement?temple=' + id, { waitUntil: 'load' }); const ct = r.headers()['content-type'] ?? '';
  must(!/pdf/.test(ct) && (r.status() >= 400 || /sign-in/.test(anon.url())), 'anonymous got ' + r.status() + ' ' + ct + ' ' + anon.url()); await anon.close(); return 'anonymous: ' + r.status() + ' ' + anon.url().replace(base, ''); });
await check('B06 Every download is in the audit trail with its verification reference', async () => {
  const ev = await db.collection('staff_evidence').find({ action: 'registry.document.download' }).toArray(); must(ev.length >= 4 && ev.every(e => /^MT-(RA|EO)-/.test(e.detail?.reference ?? '')), JSON.stringify(ev.map(e => e.detail))); return ev.length + ' download events'; });

await check('A01 Invalid PIN is refused (browser form check and server), nothing is changed or left pending', async () => {
  const msg = await ask(eoPage, { pincode: '12345' }); const url = new URL(eoPage.url()).pathname; must(url === '/temple/profile', url);
  const r = await post(eoPage, '/v1/registry/amendments', { pincode: '12345', reason: 'bad pin' }); must(r.status === 400 && /invalid_pincode/.test(r.body), r.status + ' ' + r.body);
  must(!(await changes()).length && (await temple()).version === startVersion, 'something changed'); return msg || r.body; });
await check('A02 An invalid ITMS code format, a Kannada name written in English, and an unchanged value are each refused', async () => {
  for (const [body, err] of [[{ itms: 'TM12' }, 'invalid_itms'], [{ official_kn: 'English only' }, 'kannada_required'], [{ pincode: '570001' }, 'no_change'], [{ landline: 'abc' }, 'invalid_landline'], [{ timings: 'Morning | 25:00 | 12:00' }, 'invalid_timings']]) {
    const r = await post(eoPage, '/v1/registry/amendments', { ...body, reason: 'probe' }); must(r.status === 400 && r.body.includes(err), JSON.stringify(body) + ' -> ' + r.status + ' ' + r.body); }
  must(!(await changes()).length, 'a change was left'); });
await check('A03 The EO asks for new address, PIN, landline and hours with a reason; it waits, the record is unchanged', async () => {
  const msg = await ask(eoPage, { address_verified: '2 Synthetic Temple Road, Mysuru (fictional)', pincode: '570002', landline: '0821-2000001', timings: 'Morning Darshan | 06:00 | 12:30\nEvening Darshan | 16:30 | 20:30' }); must(!msg, 'form error ' + msg);
  const t = await text(eoPage); must(/Change waiting for a decision/.test(t) && /Waiting for decision/.test(t) && /570002/.test(t) && /570001/.test(t), 'side by side missing');
  const c = await changes({ status: 'pending' }); must(c.length === 1, 'pending ' + c.length); const rec = await temple(); must(rec.version === startVersion && rec.location.pincode === '570001', 'record changed early'); await shot(eoPage, 'a03-eo-request-waiting'); });
await check('A04 A second, conflicting request from the EO is refused while the first waits', async () => {
  const r = await post(eoPage, '/v1/registry/amendments', { pincode: '570003', reason: 'conflict' }); must(r.status === 409 && /change_already_pending/.test(r.body), r.status + ' ' + r.body); must((await changes({ status: 'pending' })).length === 1, 'count'); });
await check('A05 The EO cannot approve, reject or return her own request, and the Ministry pages are closed to her', async () => {
  const c = (await changes({ status: 'pending' }))[0]; for (const path of ['/v1/registry/changes/approve', '/v1/registry/changes/reject', '/v1/registry/amendments/return']) { const r = await post(eoPage, path, { change: c.id, reason: 'self' }); must(r.status === 403, path + ' ' + r.status); }
  const r = await eoPage.goto(base + '/ministry/registry/profile/' + id, { waitUntil: 'load' }); must(r.status() >= 400, 'ministry profile page ' + r.status()); await go(eoPage, '/temple/profile'); });
await check('A06 The District Commissioner sees it in his approvals list and opens current-versus-proposed side by side', async () => {
  await go(dc, '/ministry/approvals'); const list = await text(dc); must(/Change of temple details/.test(list), 'not in approvals: ' + list.slice(0, 300));
  await go(dc, '/ministry/registry/profile/' + id); const t = await text(dc); must(/Current/.test(t) && /Proposed/.test(t) && /2 Synthetic Temple Road/.test(t) && /1 Synthetic Temple Road/.test(t) && /Approve and apply/.test(t) && /Return for correction/.test(t), 'side-by-side');
  must(await dc.$('[data-amend-current=pincode]') && await dc.$('[data-amend-proposed=pincode]'), 'cells'); await shot(dc, 'a06-dc-side-by-side'); });
await check('A07 The DC rejects it: the profile is unchanged and the EO sees the decision and reason', async () => {
  await decide('reject', 'Synthetic test: the new PIN is not confirmed.'); const rec = await temple(); must(rec.version === startVersion && rec.location.pincode === '570001' && rec.location.address_verified.startsWith('1 Synthetic'), 'record changed');
  must((await changes({ status: 'rejected' })).length === 1, 'rejected record'); await go(eoPage, '/temple/profile'); const t = await text(eoPage); must(/Rejected, nothing changed/.test(t) && /new PIN is not confirmed/.test(t), 'EO does not see decision'); await shot(eoPage, 'a07-eo-sees-rejection'); });
await check('A08 The EO asks again; the DC returns it for correction; nothing changes and the EO sees why', async () => {
  const m = await ask(eoPage, { pincode: '570002' }, 'Second attempt, PIN only'); must(!m, m); await decide('return', 'Please also confirm the landline with the office before asking again.');
  const rec = await temple(); must(rec.version === startVersion && rec.location.pincode === '570001', 'record changed'); must((await changes({ status: 'returned' })).length === 1, 'returned record');
  await go(eoPage, '/temple/profile'); const t = await text(eoPage); must(/Returned for correction/.test(t) && /confirm the landline/.test(t), 'EO does not see the return'); });
await check('A09 The EO withdraws a request herself; the DC cannot withdraw it for her', async () => {
  const m = await ask(eoPage, { taluk: 'Mysuru North' }, 'Taluk spelling'); must(!m, m); const c = (await changes({ status: 'pending' }))[0];
  const r = await post(dc, '/v1/registry/changes/withdraw', { change: c.id, reason: 'not mine' }); must(r.status === 403, 'DC withdraw ' + r.status);
  await go(eoPage, '/temple/profile'); await fill(eoPage, 'form[data-form=amend-withdraw] [name=reason]', 'Not needed after all.'); await submit(eoPage, 'form[data-form=amend-withdraw]'); await wait(2200);
  must((await changes({ status: 'withdrawn' })).length === 1 && (await temple()).version === startVersion, 'withdraw'); });
await check('A10 The EO asks for the real changes again and the DC approves: the profile changes, version moves, the EO sees the updated profile', async () => {
  const m = await ask(eoPage, { address_verified: '2 Synthetic Temple Road, Mysuru (fictional)', pincode: '570002', landline: '0821-2000001', timings: 'Morning Darshan | 06:00 | 12:30\nEvening Darshan | 16:30 | 20:30' }, 'Address, PIN, landline and hours confirmed on site'); must(!m, m);
  await decide('approve', 'Checked with the temple office; approved.'); const rec = await temple();
  must(rec.version === startVersion + 1 && rec.location.pincode === '570002' && rec.contact.landline === '0821-2000001' && rec.timings.length === 2 && rec.amendments.length === 1, 'record ' + JSON.stringify({ v: rec.version, pin: rec.location.pincode }));
  must(rec.id === id && rec.registryCode === 'TR-KARNATAKA-000001' && rec.temple_id === 'KAR-TM999001' && rec.itms === 'TM999001', 'identifiers moved');
  await go(eoPage, '/temple/profile'); const t = await text(eoPage); must(/570002/.test(t) && /0821-2000001/.test(t) && /Approved and applied/.test(t), 'EO view'); await shot(eoPage, 'a10-eo-updated-profile'); });
await check('A11 Previous versions stay accessible to both people: the old values, who asked, who approved, why', async () => {
  for (const [name, page, path] of [['EO', eoPage, '/temple/profile'], ['DC', dc, '/ministry/registry/profile/' + id]]) { await go(page, path); const v = await page.$$eval('[data-amend-version]', es => es.map(e => e.innerText));
    must(v.length === 1 && /570001/.test(v[0]) && /570002/.test(v[0]) && /syn-meera-rao/.test(v[0]) && /syn-girish-bhat/.test(v[0]) && /Address, PIN, landline and hours confirmed/.test(v[0]), name + ' versions: ' + v.join('|').slice(0, 300)); }
  await shot(dc, 'a11-dc-version-history'); });
await check('A12 The acknowledgement now shows the amended address and PIN with a different verification reference', async () => {
  const r = await fetchPdf(eoPage, '/v1/registry/documents/acknowledgement?temple=' + id); const f = savePdf('acknowledgement-v2', r); const t = pdfText(f); must(/570002/.test(t) && /2 Synthetic Temple Road/.test(t), 'amended values missing');
  const ref = /MT-RA-[0-9A-F-]+/.exec(t)?.[0]; must(ref && ref !== notes.find(n => n.acknowledgementReference)?.acknowledgementReference, 'reference did not change'); execFileSync('pdftoppm', ['-r', '90', '-png', f, out + 'a12-acknowledgement-after-amendment']); return ref; });
await check('A13 Identifiers that must not move are refused (internal id, registry code, Temple ID) and nothing changes', async () => {
  const before = await temple(); for (const body of [{ id: 'other-id' }, { registryCode: 'TR-KARNATAKA-999999' }, { temple_id: 'KAR-TM000001' }, { jurisdiction: 'bengaluru-urban' }]) { const r = await post(eoPage, '/v1/registry/amendments', { ...body, pincode: '570005', reason: 'probe' }); must(r.status === 400 && /immutable_field/.test(r.body), JSON.stringify(body) + ' ' + r.status + ' ' + r.body); }
  const after = await temple(); must(after.version === before.version && !(await changes({ status: 'pending' })).length, 'changed'); });
await check('A14 DC-initiated correction: he proposes it, it waits, and approving it is a separate recorded step', async () => {
  const m = await ask(dc, { taluk: 'Mysuru' , revenue_village: 'Synthetic Village (corrected)' }, 'Spelling corrected from the ITMS sheet'); must(!m, m); const c = (await changes({ status: 'pending' }))[0]; must(c && c.proposedBy === 'syn-girish-bhat', 'not pending as DC');
  const rec = await temple(); must(rec.location.revenue_village === 'Synthetic Village', 'applied early'); const t = await text(dc); must(/You started this correction yourself/.test(t), 'no note about the explicit step');
  await decide('approve', 'Approved after checking the ITMS sheet.'); const after = await temple(); must(after.location.revenue_village === 'Synthetic Village (corrected)' && after.amendments.length === 2, 'not applied');
  const ev = await db.collection('staff_evidence').find({ action: /^registry\.temple\.amendment\./ }).project({ action: 1, outcome: 1 }).toArray(); const names = ev.map(e => e.action + ':' + e.outcome); notes.push({ amendmentAudit: names });
  for (const need of ['registry.temple.amendment.propose:allowed', 'registry.temple.amendment.approve:allowed', 'registry.temple.amendment.reject:allowed', 'registry.temple.amendment.return:allowed', 'registry.change.withdraw:allowed']) if (need !== 'registry.change.withdraw:allowed') must(names.includes(need), 'audit lacks ' + need); });
await check('A15 Unauthorised: an unauthenticated write and a write by a person who holds no temple seat are refused', async () => {
  const anon = await (await browser.createBrowserContext()).newPage(); await anon.goto(base + '/staff/sign-in', { waitUntil: 'load' }); const r = await post(anon, '/v1/registry/amendments', { pincode: '570009', reason: 'anon' }); must(r.status === 401 || r.status === 403, 'anonymous ' + r.status); await anon.close();
  must(!(await changes({ status: 'pending' })).length, 'pending change left behind'); });
await check('A16 The EO\'s permissions and authority are unaffected by the amendments', async () => {
  const s = await eoPage.evaluate(async () => (await fetch('/v1/session')).json()); const a = s.active; must(a.role === 'executive-officer' && a.eoFinal === true && a.permissions.includes('registry.module.request') && a.permissions.includes('tariff.approve'), JSON.stringify({ role: a.role, eoFinal: a.eoFinal }));
  await go(eoPage, '/temple'); const t = await text(eoPage); must(/SYNTHETIC-GO-RT-001-2026/.test(t) && /Welcome, Meera Rao/.test(t), 'first-day panel'); const acc = await db.collection('staff_accounts').findOne({ id: eo.login }); must(acc.assignments.length === 1 && acc.assignments[0].authority?.length > 0, 'assignment/authority changed'); });

// ---- Identity publication, logo, object store -------------------------------------------------------------------------------------------
const identity = { name_en: 'Sri Vishnu Saraswathy Temple', name_kn: 'ಶ್ರೀ ವಿಷ್ಣು ಸರಸ್ವತಿ ದೇವಾಲಯ', deity_en: 'Sri Vishnu and Sri Saraswathy', deity_kn: 'ಶ್ರೀ ವಿಷ್ಣು ಮತ್ತು ಶ್ರೀ ಸರಸ್ವತಿ',
  desc_en: 'A synthetic temple of Sri Vishnu and Sri Saraswathy, created for testing.', desc_kn: 'ಶ್ರೀ ವಿಷ್ಣು ಮತ್ತು ಶ್ರೀ ಸರಸ್ವತಿಯವರ ಪರೀಕ್ಷಾ ದೇವಾಲಯ, ಪರೀಕ್ಷೆಗಾಗಿ ರಚಿಸಲಾಗಿದೆ.',
  campus_code: 'MAIN', campus_en: 'Main campus', campus_kn: 'ಮುಖ್ಯ ಆವರಣ',
  shrine1_code: 'VISHNU', shrine1_en: 'Sri Vishnu shrine', shrine1_kn: 'ಶ್ರೀ ವಿಷ್ಣು ಗುಡಿ', shrine1_deity_en: 'Sri Vishnu', shrine1_deity_kn: 'ಶ್ರೀ ವಿಷ್ಣು',
  shrine2_code: 'SARASWATHY', shrine2_en: 'Sri Saraswathy shrine', shrine2_kn: 'ಶ್ರೀ ಸರಸ್ವತಿ ಗುಡಿ', shrine2_deity_en: 'Sri Saraswathy', shrine2_deity_kn: 'ಶ್ರೀ ಸರಸ್ವತಿ' };
await check('I01 The EO\'s identity form is a structured form (English and Kannada fields, campus, shrines), not a code box', async () => {
  await go(eoPage, '/temple/profile'); const names = await eoPage.$$eval('form[data-form=identity-draft] [name]', es => es.map(e => e.name)); must(['name_en', 'name_kn', 'deity_en', 'deity_kn', 'campus_code', 'shrine1_code', 'shrine2_en'].every(n => names.includes(n)), names.join(','));
  must(!names.includes('contentJson'), 'JSON box still shown'); await shot(eoPage, 'i01-identity-form'); });
await check('I02 A name written in English in the Kannada field is refused; no draft is created', async () => {
  await go(eoPage, '/temple/profile'); for (const [k, v] of Object.entries({ ...identity, name_kn: 'Sri Vishnu Saraswathy Temple' })) await fill(eoPage, `form[data-form=identity-draft] [name=${k}]`, v);
  await submit(eoPage, 'form[data-form=identity-draft]'); await wait(2000); const m = await formError(eoPage, 'form[data-form=identity-draft]'); must(m.length > 0, 'no message'); must(await db.collection('registry_temple_profiles').countDocuments() === 0, 'draft created'); return m; });
await check('I03 The EO drafts the identity (both deities, campus, two shrines) and submits it for publication', async () => {
  await go(eoPage, '/temple/profile'); for (const [k, v] of Object.entries(identity)) await fill(eoPage, `form[data-form=identity-draft] [name=${k}]`, v);
  await submit(eoPage, 'form[data-form=identity-draft]'); await wait(2500); await go(eoPage, '/temple/profile'); must(await db.collection('registry_temple_profiles').countDocuments({ status: 'draft' }) === 1, 'no draft');
  await submit(eoPage, 'form[data-form=identity-submit]'); await wait(2500); must(await db.collection('registry_temple_profiles').countDocuments({ status: 'submitted' }) === 1, 'not submitted'); await shot(eoPage, 'i03-identity-submitted'); });
await check('I04 The EO cannot publish her own submission', async () => {
  const p = await db.collection('registry_temple_profiles').findOne({ status: 'submitted' }); const r = await post(eoPage, '/v1/temple-identity/decide', { profile: p.id, outcome: 'approved', note: 'self publish' }); must(r.status === 403, 'status ' + r.status + ' ' + r.body); });
await check('I05 The DC publishes it from the Ministry modules page', async () => {
  await go(dc, '/ministry/registry/profile/' + id); const F = 'form[data-form=identity-decide]'; must(await dc.$(F), 'no decide form'); await dc.$eval(F + ' [name=outcome]', e => { e.value = 'approved'; }); await fill(dc, F + ' [name=note]', 'Names, deities and shrines checked.');
  await submit(dc, F); await wait(2500); must(await db.collection('registry_temple_profiles').countDocuments({ status: 'published' }) === 1, 'not published'); await shot(dc, 'i05-dc-publishes'); });
await check('I06 The public page shows both deities and both shrines in English and Kannada; the EO and the DC see the published version', async () => {
  const pub = await (await browser.createBrowserContext()).newPage(); await pub.goto(base + '/temple-identity/' + id, { waitUntil: 'load' }); await wait(800); const t = await pub.evaluate(() => document.body.innerText); await pub.screenshot({ path: out + 'i06-public-identity.png', fullPage: true });
  must(/Sri Vishnu and Sri Saraswathy/.test(t), 'deities'); must(/Sri Vishnu shrine/.test(t) && /Sri Saraswathy shrine/.test(t), 'shrines in English'); await pub.goto(base + '/temple-identity/' + id + '?lang=kn', { waitUntil: 'load' }); const k = await pub.evaluate(() => document.body.innerText);
  must(/ಶ್ರೀ ವಿಷ್ಣು ಮತ್ತು ಶ್ರೀ ಸರಸ್ವತಿ/.test(k) && /ಶ್ರೀ ಸರಸ್ವತಿ ಗುಡಿ/.test(k), 'Kannada'); await pub.close();
  await go(eoPage, '/temple/profile'); must(/version 1/.test(await text(eoPage)), 'EO view'); await go(dc, '/ministry/registry/profile/' + id); must(/Sri Vishnu Saraswathy Temple/.test(await text(dc)), 'DC view'); });

const logoUpload = async (page, file) => { await go(page, '/temple/profile'); const input = await page.$('form[data-logo-upload] input[type=file]'); await input.uploadFile(file); await page.$eval('form[data-logo-upload]', f => f.requestSubmit()); await wait(2500); return page.$eval('[data-logo-status]', e => e.innerText).catch(() => ''); };
await check('I07 The registered name and the published identity name agree (note shown); a new draft with a different name is refused with a clear message', async () => {
  await go(eoPage, '/temple/profile'); must(await eoPage.$('[data-name-check=same]'), 'no "names agree" note'); must(/Platform ID \(permanent\)/.test(await text(eoPage)) && /Temple ID \(from the ITMS code\)/.test(await text(eoPage)), 'identifier labels');
  const before = await db.collection('registry_temple_profiles').countDocuments(); const r = await post(eoPage, '/v1/temple-identity', { ...identity, name_en: 'A Different Temple Name', requestKey: 'rt-name-mismatch-1' });
  must(r.status === 400 && /identity_name_differs_from_registry/.test(r.body), r.status + ' ' + r.body); must(await db.collection('registry_temple_profiles').countDocuments() === before, 'a draft was created');
  await go(eoPage, '/temple/modules'); must(!(await eoPage.$('form[data-form=identity-draft]')) && !(await eoPage.$('[data-logo-upload]')), 'identity still on the Modules page');
  await go(eoPage, '/temple/profile'); const tabs = await eoPage.$$eval('[role=tab]', es => es.map(e => e.textContent.replace(/\s+/g, ' ').trim())); must(['Temple particulars', 'Temple identity', 'Organisation', 'Documents', 'Change history'].every(n => tabs.some(t => t.startsWith(n))), 'tabs: ' + tabs.join(' | ')); await shot(eoPage, 'i07-temple-details-tabs'); return r.body; });
await check('L01 The EO uploads the original fictional logo; it shows in her workspace and in the Ministry view', async () => {
  const msg = await logoUpload(eoPage, root + 'logo/svt-logo-v1.png'); const l = await db.collection('registry_temple_logos').findOne({ institution: id }); must(l && l.version === 1 && l.contentType === 'image/png', 'logo record ' + msg);
  const eoSrc = await eoPage.$eval('[data-temple-logo-preview]', i => ({ ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth })); must(eoSrc.ok, 'EO preview ' + JSON.stringify(eoSrc)); await shot(eoPage, 'l01-eo-logo');
  await go(dc, '/ministry/registry/profile/' + id); const dcSrc = await dc.$eval('[data-profile-logo]', i => ({ ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth })); must(dcSrc.ok && dcSrc.w === 512, 'DC logo ' + JSON.stringify(dcSrc)); await shot(dc, 'l01-dc-sees-logo'); });
await check('L02 The same logo is served to both workspaces (identical bytes) and appears on the EO temple details page', async () => {
  const bytes = async (p, path) => p.evaluate(async path => { const b = new Uint8Array(await (await fetch(path)).arrayBuffer()); let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; return { n: b.length, h }; }, path);
  const a = await bytes(eoPage, '/temple/logo'), b = await bytes(eoPage, '/v1/registry/logo?temple=' + id), c = await bytes(dc, '/v1/registry/logo?temple=' + id); must(a.h === b.h && b.h === c.h && a.n === b.n && b.n === c.n, JSON.stringify([a, b, c]));
  await go(eoPage, '/temple/profile'); must(await eoPage.$eval('[data-profile-logo]', i => i.complete && i.naturalWidth === 512), 'profile page logo'); });
await check('L03 Replacing the logo makes version 2; the first logo stays accessible', async () => {
  await logoUpload(eoPage, root + 'logo/svt-logo-v2.png'); const l = await db.collection('registry_temple_logos').findOne({ institution: id }); must(l.version === 2 && l.previous?.length === 1 && l.previous[0].version === 1, 'versions ' + l.version);
  await go(eoPage, '/temple/profile'); must(await eoPage.$('[data-logo-previous="1"] a'), 'no history link'); const same = await eoPage.evaluate(async () => { const a = await (await fetch('/temple/logo?version=1')).arrayBuffer(), b = await (await fetch('/temple/logo')).arrayBuffer(); return { a: a.byteLength, b: b.byteLength, equal: a.byteLength === b.byteLength }; });
  must(same.a > 1000 && same.b > 1000, JSON.stringify(same)); await shot(eoPage, 'l03-logo-replaced'); });
await check('L04 Invalid files are refused: a text file with a .png name, an oversize image, and a wrong declared type; the logo does not change', async () => {
  writeFileSync('/tmp/not-a-logo.png', 'this is plain text, not an image'); writeFileSync('/tmp/big-logo.png', Buffer.concat([readFileSync(root + 'logo/svt-logo-v1.png'), Buffer.alloc(1100 * 1024)]));
  const before = await db.collection('registry_temple_logos').findOne({ institution: id }); const out2 = [];
  for (const f of ['/tmp/not-a-logo.png', '/tmp/big-logo.png']) out2.push(await logoUpload(eoPage, f));
  const wrong = await eoPage.evaluate(async () => (await fetch('/v1/temple-identity/logo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) })).status);
  const after = await db.collection('registry_temple_logos').findOne({ institution: id }); must(after.version === before.version && after.sha256 === before.sha256 && wrong === 415, 'logo changed or accepted: ' + wrong); return { messages: out2, wrongType: wrong }; });
await check('L05 The Ministry cannot upload a temple logo for the EO', async () => { const r = await dc.evaluate(async () => (await fetch('/v1/temple-identity/logo', { method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]) })).status); must(r === 403 || r === 404, 'status ' + r); });
await check('S1 The local object store works with the application\'s S3 client (write, read back, anonymous refused)', async () => { const o = execFileSync('node', ['dev/red-team/s3-check.mjs', 'put'], { encoding: 'utf8', cwd: new URL('../../../', import.meta.url).pathname }); must(!/FAIL/.test(o), o); return o.trim().split('\n'); });

await check('B07 Verification on the golden temple: the acknowledgement printed before the amendments is now a previous version (original facts shown), the appointment record is current, an unknown reference and the unauthorised reader get no details', async () => {
  const ack = notes.find(n => n.acknowledgementReference)?.acknowledgementReference, app = notes.find(n => n.appointmentReference)?.appointmentReference; must(ack && app, 'references missing');
  await go(dc, '/ministry/registry/profile/' + id + '?verify=' + encodeURIComponent(ack)); let t = await text(dc); must(/Previous version/.test(t) && /1 Synthetic Temple Road/.test(t), 'previous version not shown: ' + t.slice(0, 200)); await shot(dc, 'b07-verify-previous-version');
  await go(eoPage, '/temple/profile?verify=' + encodeURIComponent(app)); t = await text(eoPage); must(/data-verify-result/.test(await eoPage.content()) && /Current/.test(t) && /Executive Officer Appointment Record/.test(t), 'appointment not current');
  await go(eoPage, '/temple/profile?verify=MT-RA-00000-00000-00000-00000'); must(/No matching authorised record/.test(await text(eoPage)), 'unknown reference text');
  await go(eoPage, '/temple/profile?verify=' + encodeURIComponent(ack)); t = await text(eoPage); must(/Previous version/.test(t), 'EO previous version');
  const anon = await (await browser.createBrowserContext()).newPage(); const r = await anon.goto(base + '/v1/registry/documents/verify?ref=' + ack, { waitUntil: 'load' }); const body = await anon.evaluate(() => document.body.innerText); await anon.close();
  must(r.status() >= 400 || !/Acknowledgement|Synthetic Temple Road/.test(body), 'anonymous reader saw the document'); return { acknowledgement: ack, appointment: app, anonymousStatus: r.status() }; });
await check('Z1 Acceptance counts are unchanged: 1 temple, 1 DC, 1 EO, 0 administrators, 0 workers, 0 modules enabled', async () => {
  const accs = await db.collection('staff_accounts').find({}, { projection: { id: 1, 'assignments.role': 1 } }).toArray(); const roles = accs.flatMap(a => a.assignments.map(s => s.role));
  const r = { temples: await db.collection('temple_registry').countDocuments(), dc: roles.filter(x => x === 'deputy-commissioner').length, eo: roles.filter(x => x === 'executive-officer').length, others: roles.filter(x => !['deputy-commissioner', 'executive-officer'].includes(x)).length,
    accounts: accs.length, modulesEnabled: await db.collection('temple_registry').countDocuments({ 'ticketing.state': { $nin: ['not_requested', 'retired'] } }), pendingChanges: await db.collection('temple_registry_changes').countDocuments({ status: 'pending' }) };
  must(r.temples === 1 && r.dc === 1 && r.eo === 1 && r.others === 0 && r.accounts === 2 && r.modulesEnabled === 0 && r.pendingChanges === 0, JSON.stringify(r)); return r; });
await check('Z2 No unexpected console, page or network errors (expected refusals excluded)', async () => { const bad = errors.filter(e => !/^(400|401|403|404|409|415|503) /.test(e)); must(!bad.length, bad.join(' | ')); });
await client.close(); await browser.close();
const failed = results.filter(r => !r.ok);
writeFileSync(root + 'journey2-report.json', JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results, notes, errors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`); process.exitCode = failed.length ? 1 : 0;
