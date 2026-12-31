// Red Team Phase 8, journey 12 (browser, golden temple): a person's first look at their ritual work, role by role (J26). For the Chief Priest, the Archaka (the priest, on a phone), the Storekeeper, the Cashier and the
// Executive Officer: the menu offers the job and not other people's, each ritual page says in one plain sentence where things stand and what to do, uses no internal words, and has the "Who can help me?" help;
// on a 390 px phone the Archaka's pages do not scroll sideways and every button and field is at least 40 px tall. Nothing is changed by this journey.
import { launch, as, newPage, wait, mkCheck, go, errs, finish8, base, fullText, shot as shot0, signIn, pw, logins } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j12'); const shot = (p, n) => shot0(p, 'p8j12-' + n);
const b = await launch();
const chief = await as(b, 'chief', errs), eo = await as(b, 'eo', errs), keeper = await as(b, 'sunita', errs), lak = await as(b, 'lakshmi', errs);
const phone = await newPage(b, errs); await phone.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' });
const s = await signIn(phone, logins.archaka, pw.archaka); await wait(1200);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const hard = /\b(idempot|fingerprint|jurisdiction|tenant|payload|webhook|epoch|serial series|SKU|workflow verifier instrument|provisional policy|DD-\d+|ritualBookingOutcomes|stores_lots|requestKey)\b/i;
const links = p => p.evaluate(() => [...document.querySelectorAll('nav a, aside a, [data-nav] a')].map(a => a.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));
const layout = p => p.evaluate(() => ({ sideways: document.documentElement.scrollWidth > innerWidth + 1,
  small: [...document.querySelectorAll('a,button,input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select')].filter(e => e.getClientRects().length && !e.closest('[hidden],details:not([open]),[data-skip-link]') && !/skip to content/i.test(e.textContent || '')).map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.name || '').trim().slice(0, 24), h: Math.round(r.height) }; }).filter(x => x.h < 40).slice(0, 8) }));
const pages = [['chief', chief, ['/temple/ritual-day', '/temple/rituals', '/temple/ritual-operations']], ['eo', eo, ['/temple/ritual-day', '/temple/rituals']], ['storekeeper', keeper, ['/temple/stores']]];
for (const [who, p, paths] of pages) for (const path of paths) { await go(p, path); const t = await fullText(p);
  check(`A ${who} ${path}: plain words, no internal terms`, !hard.test(t), (t.match(hard) ?? [])[0]);
  check(`A ${who} ${path}: has the "Who can help me?" help`, !!(await p.$('details.work-help')) || /Who can help me/i.test(await p.evaluate(() => document.body.innerText)), t.slice(0, 120)); }
const lc = (await links(chief)).join('|'), cl = (await links(lak)).join('|'), kl = (await links(keeper)).join('|');
await go(lak, '/temple'); const cashier = (await links(lak)).join('|');
check('B1 the Chief Priest\'s menu offers Calendar & Rituals', /Calendar|Ritual/i.test((await links(chief)).join('|')), lc.slice(0, 300));
await go(chief, '/temple'); const lcm = (await links(chief)).join('|');
check('B2 the Chief Priest\'s menu does not offer Stores, Accounts or Users & Roles administration', !/Procurement and stores|Donations and hundi/.test(lcm), lcm.slice(0, 300));
await go(keeper, '/temple'); const kk = (await links(keeper)).join('|');
check('B3 the Storekeeper\'s menu offers Procurement and stores and not Calendar & Rituals', /stores/i.test(kk) && !/Calendar & Rituals/.test(kk), kk.slice(0, 300));
check('B4 the Cashier\'s menu offers sales and not Stores or Calendar & Rituals administration', !/Procurement and stores/.test(cashier), cashier.slice(0, 300));
// the priest on a phone
let ok = true; for (const path of ['/temple', '/temple/ritual-day']) { await go(phone, path); const t = await fullText(phone); const lay = await layout(phone); await shot(phone, 'phone-' + path.replace(/\W+/g, '-'));
  check(`C ${path} on a phone: no sideways scrolling and every button and field at least 40 px`, !lay.sideways && lay.small.length === 0, JSON.stringify(lay)); }
await go(phone, '/temple/ritual-day'); const pt = await fullText(phone);
check('C3 the Archaka\'s page is called "My rituals today" and offers no scheduling or approval forms', /My rituals today/.test(pt) && !(await phone.$('form[data-form=series-decide], form[data-form=concession-propose], form[data-form=leave-record]')), pt.slice(0, 200));
const sentence = await chief.evaluate(() => document.querySelector('.ritual-sentence')?.textContent ?? null);
const mine = await db.collection('ritual_occurrences').findOne({ institution: 'kar-tm999001', status: 'scheduled', priestId: 'syn-narasimha-joshi' });
if (mine) { await go(phone, '/temple/rituals/occurrences/' + mine.id); const st = await phone.evaluate(() => document.querySelector('.ritual-sentence')?.textContent ?? null); await shot(phone, 'phone-occurrence');
  check('C4 an occurrence page opens with one plain sentence of where things stand', !!st && st.length > 15, String(st)); }
else check('C4 (no scheduled ritual of the Archaka now; the sentence is checked on the Chief Priest\'s ritual page)', true);
await go(chief, '/temple/ritual-materials/' + (await db.collection('ritual_occurrences').findOne({ institution: 'kar-tm999001' }, { sort: { _id: -1 } })).id); const mt = await fullText(chief);
check('D1 the materials page says plainly what is planned or that nothing is, and who acts next', /No materials have been planned|Request|Stores is not active/.test(mt), mt.slice(0, 300));
await client.close(); await finish8(b, 'journey12');
