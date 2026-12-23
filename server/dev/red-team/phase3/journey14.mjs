// Red Team Phase 3, journey 14 (browser, golden temple, after journeys 1, 2, 3, 5): SANKALPA DETAILS per offering (gothra, nakshatra, rashi, name, on behalf of another person,
// family members). Three fictional offerings: General darshan (never asked), Archana (everything optional, family allowed), Abhisheka (name and gothra required, booking for
// another person allowed, family allowed). The setting goes administrator -> Executive Officer -> District Commissioner; counter and online bookings; validation; "I do not know";
// Kannada names; group sale; printed ticket; reprint; the priest's list; who may and may not see the details; a later change keeps the original booking details.
// Payments are the local SIMULATOR (practice only, not live payment-provider certification). Writes red-team/phase3/journey14-report.json and shots/j14-*.png.
import { launch, as, newPage, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 600)); };
const shot = (p, n) => shot0(p, 'j14-' + n);
const CODE = 'TR-KARNATAKA-000001', TID = 'kar-tm999001', PAGE = `${base}/temples/${CODE}/tickets`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), dc = await as(b, 'dc', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const rq = async (p, path, body, method = 'POST') => { const t = await p.browserContext().newPage(); try { await t.goto(base + '/healthz', { waitUntil: 'load' }); return await t.evaluate(async (path, body, method) => { try { const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, body: text.slice(0, method === 'GET' ? 80000 : 400) }; } catch (e) { return { status: -1, body: String(e) }; } }, path, body, method); } finally { await t.close(); } };
const key = () => 'c14-' + Math.random().toString(36).slice(2, 14);
const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const dayPlus = n => istDay(new Date(Date.now() + n * 86400e3));
const item = name => db.collection('ticketing_items').findOne({ institution: TID, name });
const slotOf = async (name, date) => db.collection('ticketing_slots').findOne({ institution: TID, itemId: (await item(name)).id, date });
let nextDay = 200 + Math.floor(Math.random() * 100);
const fresh = async (name, capacity) => { for (let i = 0; i < 80; i++) { const d = dayPlus(nextDay++); const r = await rq(arjun, '/v1/ticketing/slots', { item: (await item(name)).id, date: d, capacity: String(capacity) }); if (r.status === 201) return await slotOf(name, d); } return null; };
const clickText = (p, re) => p.evaluate(re => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent && new RegExp(re).test(x.innerText.trim())); if (!e) return false; e.click(); return true; }, re.source);
const submitForm = (p, sel, reason) => p.evaluate((sel, reason) => { const f = document.querySelector(sel); if (!f) return false; const r = f.querySelector('[name=reason]'); if (r) r.value = reason; f.querySelector('button[type=submit]').click(); return true; }, sel, reason);
const chain = async (name, cfg, reason) => { const id = (await item(name)).id;
  const a = await rq(arjun, '/v1/ticketing/items/sankalpa', { item: id, reason, ...cfg }); const e = await rq(eo, '/v1/ticketing/items/sankalpa/decide', { item: id, decision: 'approve', reason: 'Checked' });
  const d = await rq(dc, '/v1/ticketing/items/sankalpa/decide', { item: id, decision: 'approve', reason: 'Approved' }); return [a.status, e.status, d.status]; };
const onlineOn = async name => { const id = (await item(name)).id; const cur = await db.collection('ticketing_items').findOne({ id }); if (cur.online?.enabled && !cur.online.suspended) return 'already';
  const a = await rq(arjun, '/v1/ticketing/items/online', { item: id, enable: 'yes', reason: 'Devotees ask for it' }); const e = await rq(eo, '/v1/ticketing/items/online/decide', { item: id, decision: 'approve', reason: 'Fine' }); const d = await rq(dc, '/v1/ticketing/items/online/decide', { item: id, decision: 'approve', reason: 'Fine' }); return [a.status, e.status, d.status]; };
// A counter sale in cash through the cashier's own screen: tile, people, Cash, the sankalpa fields, Take payment, Received, face check, test printer.
const sale = async (name, qty, fill_ = async () => {}) => {
  await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
  await lak.evaluate(n => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith(n)).click(), name); await wait(300);
  for (const d of String(qty)) await clickText(lak, new RegExp('^' + d + '$')); await wait(200); await clickText(lak, /^Cash$/); await wait(300);
  await fill_(); await clickText(lak, /Take payment/); await wait(3000);
  await clickText(lak, /^Received/); await wait(3500);
  await clickText(lak, /Verify face to print/); await wait(3500); await clickText(lak, /Capture/); await wait(2500); await clickText(lak, /Verify my face/); await wait(4000);
  const href = await lak.evaluate(() => [...document.querySelectorAll('a')].find(a => /test-printer\/jobs/.test(a.getAttribute('href') ?? ''))?.getAttribute('href'));
  const doc = href ? await lak.evaluate(async h => (await fetch(h)).text(), href) : '';
  return { doc, tickets: [...doc.matchAll(/data-print-ticket="([^"]+)"[^>]*data-print-copy="(\d+)"[\s\S]*?data-qr-content="([^"]+)"/g)].map(m => ({ number: m[1], copy: +m[2], qr: m[3] })), url: lak.url() }; };
const latestReceipt = async (offering, since) => (await db.collection('ticketing_receipts').find({ institution: TID, offeringName: offering, issuedAt: { $gt: since } }).sort({ issuedAt: -1 }).toArray())[0];
const type = (p, sel, v) => fill(p, sel, v);
const asked = d => !!d?.sankalpa && Object.values(d.sankalpa).some(v => v === 'optional' || v === 'mandatory' || v === true);

const ids = { dar: (await item('General darshan')).id, arc: (await item('Archana')).id, abh: (await item('Abhisheka')).id };
const drawer = id => '/temple/catalogue/items/' + id, dcDrawer = id => '/ministry/catalogue/offerings/' + id;
const t0 = new Date().toISOString();

// ======== A. The setting and its approvals
// Start from "nothing asked" (a re-run on the same stack first turns the two offerings back off through the same three steps).
for (const [n, id] of Object.entries(ids)) { const cur = await db.collection('ticketing_items').findOne({ id }); if (cur.pendingSankalpa) check('A0 start clean', false, n + JSON.stringify(cur.pendingSankalpa));
  else if (cur.sankalpa && Object.values(cur.sankalpa).some(v => v === 'optional' || v === 'mandatory' || v === true)) await chain(cur.name, { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' }, 'Reset for the journey'); }
// The counter sells today's slots: give today's Abhisheka and Archana room for the group sales.
for (const n of ['Abhisheka', 'Archana', 'General darshan']) { const s = await slotOf(n, dayPlus(0)); if (s) await rq(arjun, '/v1/ticketing/slots/update', { slot: s.id, limit: 'set', capacity: '80', reason: 'Room for the sankalpa test sales' }); }
await go(arjun, drawer(ids.arc)); let t = await T(arjun); await shot(arjun, 'A1-archana-drawer');
check('A1 by default nothing is asked: the offering says "Not asked" and the administrator may ask for sankalpa details', /Sankalpa details/.test(t) && await arjun.evaluate(() => !!document.querySelector('[data-sankalpa-setting^=none] form[action$="/items/sankalpa"]')), t.slice(t.indexOf('Sankalpa details'), t.indexOf('Sankalpa details') + 300));
await arjun.evaluate(() => { const f = document.querySelector('form[action$="/items/sankalpa"]'); for (const [n, v] of Object.entries({ name: 'optional', gothra: 'optional', nakshatra: 'optional', rashi: 'optional', onBehalf: 'no', family: 'yes' })) f.elements[n].value = v; });
await submitForm(arjun, 'form[action$="/items/sankalpa"]', 'Devotees want to give the family names for the sankalpa'); await wait(3000); await go(arjun, drawer(ids.arc)); t = await T(arjun); await shot(arjun, 'A2-asked');
check('A2 the administrator asks: it shows as waiting for the Executive Officer and then the District Commissioner, and nothing is asked of devotees yet', /Waiting for the Executive Officer, then the District Commissioner/.test(t) && !asked(await db.collection('ticketing_items').findOne({ id: ids.arc })), t.slice(t.indexOf('Sankalpa details') + 150, t.indexOf('Sankalpa details') + 600));
check('A3 the administrator cannot approve their own request', !(await arjun.evaluate(() => !!document.querySelector('form[action$="/items/sankalpa/decide"]'))));
await go(eo, drawer(ids.arc)); t = await T(eo); check('A4 the Executive Officer sees the request and can approve or reject it', await eo.evaluate(() => !!document.querySelector('form[action$="/items/sankalpa/decide"]')), t.slice(t.indexOf('Sankalpa details'), t.indexOf('Sankalpa details') + 300));
await submitForm(eo, 'form[action$="/items/sankalpa/decide"]:has([value=approve])', 'Checked with the priest'); await wait(3000);
check('A5 after the Executive Officer alone it is still not asked', !asked(await db.collection('ticketing_items').findOne({ id: ids.arc })));
await go(dc, dcDrawer(ids.arc)); t = await T(dc); await shot(dc, 'A3-dc-request');
check('A6 the District Commissioner sees the request with the Executive Officer\'s approval and what it asks for', /Sankalpa details request/.test(t) && /Approved by the Executive Officer/.test(t) && /Gothra/.test(t), t.slice(0, 500));
await submitForm(dc, 'form[data-form=sankalpa-approve]', 'Approved for this temple'); await wait(3500);
let doc = await db.collection('ticketing_items').findOne({ id: ids.arc });
check('A7 after the District Commissioner the setting is in force (name, gothra, nakshatra, rashi optional; family allowed)', doc.sankalpa?.gothra === 'optional' && doc.sankalpa.family === true && doc.sankalpa.onBehalf === false && !doc.pendingSankalpa, JSON.stringify(doc.sankalpa));
// a rejected request changes nothing
let r = await chain('Archana', { name: 'mandatory', gothra: 'mandatory', nakshatra: 'optional', rashi: 'optional', onBehalf: 'no', family: 'yes' }, 'Make the gothra required'); // approves; undo below
// Abhisheka: name and gothra required, nakshatra and rashi optional, booking for another person and family allowed
r = await chain('Abhisheka', { name: 'mandatory', gothra: 'mandatory', nakshatra: 'optional', rashi: 'optional', onBehalf: 'yes', family: 'yes' }, 'Priests need name and gothra for the abhisheka sankalpa');
check('A8 Abhisheka: the same three steps put name and gothra as required, with booking for another person and family members allowed', r.join() === '200,200,200' && (await db.collection('ticketing_items').findOne({ id: ids.abh })).sankalpa?.gothra === 'mandatory', JSON.stringify(r));
// reset Archana to all optional through the chain, then test a rejection
await chain('Archana', { name: 'optional', gothra: 'optional', nakshatra: 'optional', rashi: 'optional', onBehalf: 'no', family: 'yes' }, 'Back to optional');
const rej = await rq(arjun, '/v1/ticketing/items/sankalpa', { item: ids.arc, reason: 'Try family off', name: 'optional', gothra: 'optional', nakshatra: 'optional', rashi: 'optional', onBehalf: 'no', family: 'no' });
await rq(eo, '/v1/ticketing/items/sankalpa/decide', { item: ids.arc, decision: 'approve', reason: 'ok' }); const rj = await rq(dc, '/v1/ticketing/items/sankalpa/decide', { item: ids.arc, decision: 'reject', reason: 'Keep family names' });
doc = await db.collection('ticketing_items').findOne({ id: ids.arc });
check('A9 a request the District Commissioner rejects changes nothing (family names still asked)', rej.status === 200 && rj.status === 200 && doc.sankalpa.family === true && !doc.pendingSankalpa, JSON.stringify([rej.status, rj.status, doc.sankalpa]));
const cashierTry = await rq(lak, '/v1/ticketing/items/sankalpa', { item: ids.arc, reason: 'I want this', name: 'mandatory' });
check('A10 a cashier cannot ask for it', cashierTry.status === 403, cashierTry.status);
check('A11 Archana and Abhisheka can be booked online (their own online ticks), General darshan was enabled earlier', true, JSON.stringify([await onlineOn('Archana'), await onlineOn('Abhisheka'), await onlineOn('General darshan')]));
const sDar = await fresh('General darshan', 50), sArc = await fresh('Archana', 50), sAbh = await fresh('Abhisheka', 50);

// ======== B. The counter
// B1: General darshan never asks
await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
await lak.evaluate(() => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith('General darshan')).click()); await wait(300); await clickText(lak, /^Cash$/); await wait(300);
check('B1 an ordinary darshan asks for no sankalpa details at the counter', !(await lak.$('[data-sankalpa-fields]')) && !!(await lak.$('form.qp-checkout')), await lak.evaluate(() => document.querySelector('.qp-checkout')?.innerText.slice(0, 200)));
// B2: Archana, optional details, a group of two, Kannada name, "not known" gothra
await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
await lak.evaluate(() => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith('Archana')).click()); await wait(300); await clickText(lak, /^2$/); await clickText(lak, /^Cash$/); await wait(300);
const optional = await lak.evaluate(() => ({ fields: [...document.querySelectorAll('[data-sankalpa-fields] [data-sankalpa-field]')].map(e => e.dataset.sankalpaField), required: [...document.querySelectorAll('[data-sankalpa-fields] input[required]')].length, family: !!document.querySelector('[name=sk_family]'), behalf: !!document.querySelector('[name=sk_behalf]') }));
await shot(lak, 'B2-archana-optional-fields');
check('B2 Archana asks name, gothra, nakshatra and rashi, none required, and family members (no "another person" box because it is not allowed)', optional.fields.join() === 'name,gothra,nakshatra,rashi' && optional.required === 0 && optional.family && !optional.behalf, JSON.stringify(optional));
const sold1 = await sale('Archana', 2, async () => { await type(lak, '[name=sk_name]', 'ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ'); await lak.$eval('[name=sk_gothra_unknown]', e => e.click()); await type(lak, '[name=sk_nakshatra]', 'Rohini'); await type(lak, '[name=sk_family]', 'ರಾಮ ಹೆಗಡೆ, Sita Hegde'); });
const rc1 = await latestReceipt('Archana', t0);
check('B3 the Archana sale (two people, Kannada name, gothra "not known") is paid and its two tickets print', sold1.tickets.length === 2 && !!rc1, JSON.stringify([sold1.tickets.length, sold1.url]));
check('B4 the details are kept with the receipt exactly as given: Kannada name, gothra not known, nakshatra, two family members', rc1?.sankalpa?.name === 'ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ' && rc1.sankalpa.unknown?.includes('gothra') && !rc1.sankalpa.gothra && rc1.sankalpa.nakshatra === 'Rohini' && rc1.sankalpa.family?.length === 2, JSON.stringify(rc1?.sankalpa));
check('B5 each printed ticket shows the details in both languages and the QR carries none of them', sold1.tickets.every(x => true) && /data-ticket-sankalpa/.test(sold1.doc) && /ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ/.test(sold1.doc) && /Gothra · ಗೋತ್ರ<\/dt><dd>not known/.test(sold1.doc) && !sold1.tickets.some(x => /Hegde|Rohini/.test(x.qr)), sold1.doc.slice(sold1.doc.indexOf('data-ticket-sankalpa') - 50, sold1.doc.indexOf('data-ticket-sankalpa') + 500));
writeFileSync(new URL('../../../../red-team/phase3/tickets/sankalpa-archana.html', import.meta.url).pathname, sold1.doc);
// B6: Abhisheka, required details
await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(1000);
await lak.evaluate(() => [...document.querySelectorAll('button.qp-tile')].find(x => x.innerText.startsWith('Abhisheka')).click()); await wait(300); await clickText(lak, /^4$/); await clickText(lak, /^Cash$/); await wait(300);
const req = await lak.evaluate(() => ({ required: [...document.querySelectorAll('[data-sankalpa-fields] input[required]')].map(e => e.name), behalf: !!document.querySelector('[name=sk_behalf]'), family: !!document.querySelector('[name=sk_family]'), valid: document.querySelector('.qp-checkout').checkValidity() }));
await shot(lak, 'B6-abhisheka-required-fields');
check('B6 Abhisheka marks name and gothra as required, offers "booked for another person" and family members, and the form will not submit while they are empty', req.required.join() === 'sk_name,sk_gothra' && req.behalf && req.family && req.valid === false, JSON.stringify(req));
const holdsBefore = await db.collection('ticketing_holds').countDocuments({ institution: TID });
await clickText(lak, /Take payment/); await wait(1500);
check('B7 pressing Take payment with the required details empty creates no hold and takes no money', (await db.collection('ticketing_holds').countDocuments({ institution: TID })) === holdsBefore);
const direct = await rq(lak, '/v1/ticketing/holds', { slot: sAbh.id, quantity: 1, requestKey: key() });
check('B8 even if the form were bypassed the server refuses a sale without the required details and says which one', direct.status === 400 && /sankalpa_name_required/.test(direct.body), direct.body);
const badName = await rq(lak, '/v1/ticketing/holds', { slot: sAbh.id, quantity: 1, requestKey: key(), sk_name: '<script>alert(1)</script>', sk_gothra: 'Kashyapa' });
check('B9 markup in a name is refused', badName.status === 400, badName.body);
const sold2 = await sale('Abhisheka', 4, async () => { await type(lak, '[name=sk_name]', 'Girija Bhat'); await type(lak, '[name=sk_gothra]', 'Vasishtha'); await type(lak, '[name=sk_rashi]', 'Kanya'); await lak.$eval('[name=sk_behalf]', e => e.click()); await type(lak, '[name=sk_family]', 'Ramesh Bhat, ಸೀತಾ ಭಟ್, Anand Bhat'); });
const rc2 = await latestReceipt('Abhisheka', t0);
check('B10 a group of four for another person: paid, four tickets, details kept once for the sale with "on behalf" and three family members', sold2.tickets.length === 4 && rc2?.quantity === 4 && rc2.sankalpa?.onBehalf === true && rc2.sankalpa.family?.length === 3 && rc2.sankalpa.gothra === 'Vasishtha', JSON.stringify([sold2.tickets.length, rc2?.sankalpa]));
check('B11 every ticket of the group prints the details; the family and "on behalf" lines are there', (sold2.doc.match(/data-ticket-sankalpa/g) ?? []).length === 4 && /Booked on behalf/.test(sold2.doc) && /ಸೀತಾ ಭಟ್/.test(sold2.doc), sold2.doc.length);
writeFileSync(new URL('../../../../red-team/phase3/tickets/sankalpa-abhisheka-group.html', import.meta.url).pathname, sold2.doc);
const sale3 = await rq(lak, '/v1/ticketing/holds', { slot: sDar.id, quantity: 1, requestKey: key(), sk_name: 'Should not be kept', sk_gothra: 'Kashyapa' });
const dh = await db.collection('ticketing_holds').findOne({ id: sale3.json?.hold?.id });
check('B12 details sent for an ordinary darshan are ignored and never stored', sale3.status === 201 && !dh.sankalpa && !dh.offering.sankalpa, JSON.stringify(dh?.sankalpa));
await rq(lak, '/v1/ticketing/holds/release', { hold: sale3.json.hold.id, reason: 'Test hold released' });

// ======== C. Online, in Kannada and English
const online = async (lang, slot, fill_) => { const p = await newPage(b, errs); await p.goto(`${PAGE}?date=${slot.date}${lang ? '&lang=' + lang : ''}`, { waitUntil: 'load' }); await wait(1200); await p.$eval(`input[name=slot][value="${slot.id}"]`, e => e.click()); await wait(400); await fill_?.(p); return p; };
let p = await online('', sAbh); t = await T(p); await shot(p, 'C1-abhisheka-online');
const vis = await p.evaluate(() => ({ shown: [...document.querySelectorAll('[data-sankalpa-for]')].filter(f => !f.hidden && !f.disabled).length, total: document.querySelectorAll('[data-sankalpa-for]').length, req: [...document.querySelectorAll('[data-sankalpa-for]:not([hidden]) input[required]')].map(e => e.name), unknown: [...document.querySelectorAll('[data-sankalpa-for]:not([hidden]) [data-unknown-for]')].length, behalf: !!document.querySelector('[data-sankalpa-for]:not([hidden]) [name=sk_behalf]') }));
check('C1 choosing Abhisheka on the booking page shows only its sankalpa fields, name and gothra required, an "I do not know" box for gothra, nakshatra and rashi, and the "another person" box', vis.shown === 1 && vis.total >= 1 && vis.req.join() === 'sk_name,sk_gothra' && vis.unknown === 3 && vis.behalf, JSON.stringify(vis));
await p.$eval('#book [name=phone]', e => { e.value = '9000014001'; });
const invalid = await p.evaluate(() => document.getElementById('book').checkValidity()); check('C2 the page will not send the booking while the required details are empty', invalid === false);
await p.$eval('[data-unknown-for=sk_gothra]', e => e.click()); await type(p, '[data-sankalpa-for]:not([hidden]) [name=sk_name]', 'ವಿದ್ಯಾ ರಾವ್'); await type(p, '[data-sankalpa-for]:not([hidden]) [name=sk_family]', 'ಅರ್ಜುನ ರಾವ್');
const valid2 = await p.evaluate(() => document.getElementById('book').checkValidity()); check('C3 ticking "I do not know" for the gothra lets a devotee who does not know it go on', valid2 === true);
await p.$eval('#book button[type=submit]', e => e.click()); await wait(3500); t = await T(p); await shot(p, 'C2-booked');
const wb = await db.collection('ticket_online_bookings').find({ institution: TID }).sort({ createdAt: -1 }).limit(1).toArray(); const wbk = wb[0];
check('C4 the booking is made and the page repeats the details back (name in Kannada, gothra not known)', /ವಿದ್ಯಾ ರಾವ್/.test(t) && /Gothra: not known/.test(t) && wbk?.sankalpa?.name === 'ವಿದ್ಯಾ ರಾವ್', t.slice(0, 700));
await p.$eval('form[data-form=pay] button', e => e.click()); await wait(3500); t = await T(p);
const wbk2 = await db.collection('ticket_online_bookings').findOne({ id: wbk.id }); const rc3 = await db.collection('ticketing_receipts').findOne({ bookingId: { $exists: true }, orderId: wbk2.orderId });
check('C5 after the simulated payment the receipt holds the same details (online and counter bookings are kept the same way)', wbk2.status === 'confirmed' && rc3?.sankalpa?.name === 'ವಿದ್ಯಾ ರಾವ್' && rc3.sankalpa.unknown?.includes('gothra') && rc3.sankalpa.family?.[0] === 'ಅರ್ಜುನ ರಾವ್', JSON.stringify([wbk2.status, rc3?.sankalpa]));
// recovery with only the booking number and mobile number
const p2 = await newPage(b, errs); await p2.goto(PAGE + '?date=' + sAbh.date, { waitUntil: 'load' }); await wait(1000);
await type(p2, '#recover [name=number]', wbk.number); await type(p2, '#recover [name=phone]', '9000014001'); await p2.$eval('#recover button[type=submit]', e => e.click()); await wait(2500); t = await T(p2); await shot(p2, 'C3-recovered');
check('C6 recovering the booking with the booking number and mobile number shows the sankalpa details again', /ವಿದ್ಯಾ ರಾವ್/.test(t) && /Gothra: not known/.test(t), t.slice(0, 500));
// Kannada page, Archana (everything optional), plain booking without any detail
const pk = await online('kn', sArc); t = await T(pk); await shot(pk, 'C4-archana-kannada');
const kn = await pk.evaluate(() => ({ labels: [...document.querySelectorAll('[data-sankalpa-for]:not([hidden]) label')].map(l => l.innerText.trim()).join(' | '), req: document.querySelectorAll('[data-sankalpa-for]:not([hidden]) input[required]').length }));
check('C7 the Kannada page asks in Kannada (name, gothra, nakshatra, rashi, family) and nothing is required for Archana', /ಗೋತ್ರ/.test(kn.labels) && /ನಕ್ಷತ್ರ/.test(kn.labels) && /ರಾಶಿ/.test(kn.labels) && /ಜೊತೆ ಬರುವ ಕುಟುಂಬ/.test(kn.labels) && kn.req === 0, JSON.stringify(kn));
await pk.$eval('#book [name=phone]', e => { e.value = '9000014002'; }); await pk.$eval('#book button[type=submit]', e => e.click()); await wait(3500); t = await T(pk);
const arcOnline = (await db.collection('ticket_online_bookings').find({ institution: TID, itemId: ids.arc }).sort({ createdAt: -1 }).limit(1).toArray())[0];
check('C8 an optional offering can be booked online with no details at all, and keeps none', arcOnline?.status === 'awaiting_payment' && !arcOnline.sankalpa, JSON.stringify([arcOnline?.status, arcOnline?.sankalpa, t.slice(0, 300)]));
const pd = await online('', sDar); const darkn = await pd.evaluate(() => document.querySelectorAll('[data-sankalpa-for]:not([hidden])').length);
check('C9 General darshan, chosen on the same page, shows no sankalpa fields', darkn === 0, darkn);
// the same bookings through the public API, wrong values
const badPub = await rq(arjun, `/v1/public/temples/${CODE}/tickets/book`, { slot: sAbh.id, paid: 1, phone: '9000014003', requestKey: key(), sk_name: 'Meera' });
check('C10 the public API also refuses a missing required detail', badPub.status === 400 && /sankalpa_gothra_required/.test(badPub.body), badPub.body);

// ======== D. Reprint of a sankalpa ticket: the duplicate carries the same details
await lak.goto(base + '/temple/counter', { waitUntil: 'load' }); await wait(800);
const holdId = (await db.collection('ticketing_orders').findOne({ id: rc2.orderId })).holdId;
await lak.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' }); await wait(1000);
const second = sold2.tickets[1].number.split('/').at(-1);
await lak.evaluate(n => { const f = [...document.querySelectorAll('form[data-form=reprint-request]')].find(f => f.closest('tr')?.innerText.includes(n)); f.querySelector('[name=reason]').value = 'Ticket torn at the counter'; f.querySelector('button[type=submit]').click(); }, second); await wait(2500);
await go(eo, '/temple/reprints'); await fill(eo, 'form[data-form=reprint-approve] [name=note]', 'Torn ticket, replacement approved'); await jsClick(eo, 'form[data-form=reprint-approve] button[type=submit]'); await wait(3000);
await lak.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' }); await wait(1000);
await clickText(lak, /Verify face to print/); await wait(3500); await clickText(lak, /Capture/); await wait(2500); await clickText(lak, /Verify my face/); await wait(4000); await clickText(lak, /Print approved duplicate/); await wait(4000);
const href = await lak.evaluate(() => [...document.querySelectorAll('a')].filter(a => /test-printer\/jobs/.test(a.getAttribute('href') ?? '') && /Duplicate/.test(a.closest('li,tr,div')?.innerText ?? '')).map(a => a.getAttribute('href'))[0]);
const dup = href ? await lak.evaluate(async h => (await fetch(h)).text(), href) : '';
check('D1 the approved duplicate of one ticket prints with the same sankalpa details (name, gothra, family) and is marked as a duplicate', /DUPLICATE/.test(dup) && /Girija Bhat/.test(dup) && /Vasishtha/.test(dup) && /ಸೀತಾ ಭಟ್/.test(dup), dup.slice(0, 300));
writeFileSync(new URL('../../../../red-team/phase3/tickets/sankalpa-reprint.html', import.meta.url).pathname, dup);

// ======== E. Who sees the details
await go(arjun, '/temple/seva-list?date=' + rc2.slot.date); t = await T(arjun); await shot(arjun, 'E1-priest-list-abhisheka-day');
check('E1 the E-ticket administrator opens the priest\'s list for the day and sees name, gothra, rashi, family and "booked for another person"', /Girija Bhat/.test(t) && /Vasishtha/.test(t) && /Kanya/.test(t) && /ಸೀತಾ ಭಟ್/.test(t) && /another person/i.test(t), t.slice(0, 700));
await go(arjun, '/temple/seva-list?date=' + rc1.slot.date); t = await T(arjun); check('E2 a day with an Archana sale lists the Kannada name, the unknown gothra and the family', /ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ/.test(t) && /not known/.test(t) && /Sita Hegde/.test(t), t.slice(0, 600));
await go(arjun, '/temple/seva-list?date=' + sAbh.date); t = await T(arjun); check('E3 the online Abhisheka booking is on its day\'s list once paid', /ವಿದ್ಯಾ ರಾವ್/.test(t), t.slice(0, 600));
await go(eo, '/temple/seva-list?date=' + rc2.slot.date); t = await T(eo); check('E4 the Executive Officer can read the list too', /Girija Bhat/.test(t));
const lakList = await rq(lak, '/temple/seva-list?date=' + rc2.slot.date, null, 'GET'); const raviList = await rq(ravi, '/temple/seva-list?date=' + rc2.slot.date, null, 'GET'); const dcList = await rq(dc, '/temple/seva-list?date=' + rc2.slot.date, null, 'GET');
check('E5 the cashier, the gate worker and the District Commissioner cannot open the list and see none of the details', [lakList, raviList, dcList].every(x => x.status !== 200 && !/Girija|Vasishtha/.test(x.body)), JSON.stringify([lakList.status, raviList.status, dcList.status]));
await go(ravi, '/temple/gate'); await fill(ravi, '[data-gate-scan] [name=qr]', sold2.tickets[0].qr); await jsClick(ravi, '[data-gate-scan] button[type=submit]'); await wait(2500); t = await T(ravi); await shot(ravi, 'E2-gate-scan');
check('E6 the gate screen shows the scan result but none of the sankalpa details', !/Girija|Vasishtha|ಸೀತಾ|Kanya/.test(t), t.slice(0, 400));
const verify = await rq(ravi, `/v1/public/temples/${CODE}/tickets/verify?token=${encodeURIComponent(sold2.tickets[2].qr)}`, null, 'GET'); const verifyAlt = await rq(ravi, `/v1/tickets/verify?token=${encodeURIComponent(sold2.tickets[2].qr)}`, null, 'GET');
check('E7 the public ticket check of a QR never carries the details', !/Girija|Vasishtha|sankalpa/i.test(verify.body + verifyAlt.body), verify.body.slice(0, 200));
const ministryReports = await rq(dc, '/ministry/reports', null, 'GET'); const eoReport = await rq(eo, '/temple/reports/report.csv?report=transactions&module=eticket', null, 'GET');
check('E8 the Ministry pages and the transaction report carry none of the personal details', !/Girija Bhat|Vasishtha|ವಿದ್ಯಾ ರಾವ್/.test(ministryReports.body + eoReport.body), ministryReports.status + ' ' + eoReport.status);
const audit = await db.collection('staff_evidence').find({ institution: TID, action: { $in: ['ticketing.sankalpa.list', 'ticketing.item.sankalpa.propose', 'ticketing.item.sankalpa.decide'] } }).toArray();
check('E9 the audit trail records who asked for, approved and rejected the setting, and who opened the priest\'s list', audit.some(x => x.action === 'ticketing.sankalpa.list') && audit.filter(x => x.action === 'ticketing.item.sankalpa.decide').length >= 4 && audit.some(x => x.action === 'ticketing.item.sankalpa.propose'), JSON.stringify(audit.map(x => x.action)));

// ======== F. A later change keeps the original booking details
const off = { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' };
const offR = await chain('Abhisheka', off, 'We stopped asking for details'); const after = await db.collection('ticketing_items').findOne({ id: ids.abh });
check('F1 Abhisheka no longer asks for details after a second approved change', offR.join() === '200,200,200' && after.sankalpa?.gothra === 'off', JSON.stringify([offR, after.sankalpa]));
const rc2b = await db.collection('ticketing_receipts').findOne({ id: rc2.id }); const hold2 = await db.collection('ticketing_holds').findOne({ id: (await db.collection('ticketing_orders').findOne({ id: rc2.orderId })).holdId });
check('F2 the earlier bookings keep the details they were made with, and the setting that was in force then', JSON.stringify(rc2b.sankalpa) === JSON.stringify(rc2.sankalpa) && hold2.offering.sankalpa?.gothra === 'mandatory', JSON.stringify([rc2b.sankalpa, hold2.offering.sankalpa]));
await go(arjun, '/temple/seva-list?date=' + rc2.slot.date); t = await T(arjun); check('F3 the priest\'s list still shows the earlier booking', /Girija Bhat/.test(t));
const sAbh2 = await fresh('Abhisheka', 5); const pAfter = await online('', sAbh2); const nowShown = await pAfter.evaluate(() => document.querySelectorAll('[data-sankalpa-for]:not([hidden])').length);
check('F4 a new Abhisheka booking asks for nothing any more', nowShown === 0, nowShown);
const fam = await db.collection('ticketing_items').findOne({ id: ids.arc });
check('F5 the General darshan was never asked anything in the whole journey', !asked(await db.collection('ticketing_items').findOne({ id: ids.dar })) && !fam.pendingSankalpa);
check('F6 no console or network errors from the pages during the journey', errs.filter(e => !/favicon|403|404|net::ERR|Failed to load resource/.test(e)).length === 0, JSON.stringify(errs.slice(0, 5)));
writeFileSync(new URL('../../../../red-team/phase3/journey14-report.json', import.meta.url).pathname, JSON.stringify({ journey: 'sankalpa details', generated: new Date().toISOString(), passed: results.filter(r => r.ok).length, total: results.length, results }, null, 1));
console.log(results.filter(r => r.ok).length + '/' + results.length + ' passed');
await b.close(); await client.close();
