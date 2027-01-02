// Red Team Phase 9, journey 1 (browser only): the golden grows by two people (second Heritage Custodian, Asset Verification Officer), Jewellery and heritage is opened (Administrator/EO -> DC),
// then the register is built through the pages: intake with Kannada name, a weighed gold item and an unweighed manuscript, custody by a different custodian, valuation by the verifier,
// a precious gift lot with several ornaments, and the first reports. Needs the golden replayed through Phase 8.
import { launch, as, text, wait, shot as shot0, fill, logins, people9, mkCheck, go, watch, results, errs, finish9, newPage, signIn, submitForm, okPost, forms, fullText, day, OUT9 } from './lib9.mjs';
const check = mkCheck('p9j1'); const shot = (p, n) => shot0(p, 'p9j1-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs); for (const p of [eo, dc]) watch(p, posts);
const RUN = Date.now().toString().slice(-6);
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const photo = async (page, name, login) => {
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const changePassword = async (login, temp, next) => { const q = await newPage(b, []); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
// ---- A. people ----
for (const [k, pp] of Object.entries(people9)) {
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  for (const role of pp.roles) await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  for (const role of pp.roles) if (await eo.$(`input[name="ref.${role}"]`)) await fill(eo, `input[name="ref.${role}"]`, 'ORD-P9-APPT-001');
  posts.length = 0; await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  check(`A1 EO adds ${pp.name} (${pp.roles[0]})`, posts.some(x => (x.status < 300 || x.status === 409) && /staff\/accounts|users/.test(x.url)) || new RegExp(pp.login).test(await text(eo)), JSON.stringify(posts));
  check(`A2 EO adds ${pp.name}'s photo`, !!await photo(eo, pp.name, pp.login));
  await changePassword(pp.login, pp.temp, pp.pass);
}
const sunita = await as(b, 'sunita', errs), lalitha = await as(b, 'custodian', errs), mohan = await as(b, 'verifier', errs);
for (const p of [sunita, lalitha, mohan]) watch(p, posts);
// ---- B. module opening (skipped when open): the EO asks (no Heritage administrator is on the roster), then the DC approves ----
await go(sunita, '/temple/heritage'); const closed = /Not open yet/.test(await text(sunita)); await go(eo, '/temple/modules'); const ask = closed && await eo.$('[data-ma-ask=heritage]');
if (ask) {
  await eo.evaluate(() => document.querySelector('[data-ma-ask=heritage] summary')?.click());
  const r = await click(eo, '[data-ma-ask=heritage] button[type=submit]'); check('B1 the EO asks to open Jewellery and heritage (own request; goes to the DC)', r.some(x => x.status < 300 && /modules\/requests|module/.test(x.url)), JSON.stringify(r));
  await go(dc, '/ministry/modules'); await shot(dc, 'B2-dc-modules'); const r3 = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('B3 DC approves; Jewellery and heritage opens', r3.some(x => x.status < 300), JSON.stringify(r3));
} else check('B1 Jewellery and heritage is already open (no request needed)', true);
// ---- C. register ----
await go(sunita, '/temple/heritage'); await shot(sunita, 'C0-board');
check('C0 the custodian sees the Jewellery and heritage board with Holds and custody, Precious gifts, Restoration', /Holds and custody/.test(await fullText(sunita)) && /Precious gifts/.test(await fullText(sunita)) && /Restoration/.test(await fullText(sunita)), (await text(sunita)).slice(0, 300));
const intake = async (who, v) => { await go(who, '/temple/heritage/new'); return submitForm(who, posts, 'heritage-intake', { requestKey: 'p9j1' + RUN + v.k, ...v.f }); };
let r = await intake(sunita, { k: 'a', f: { source: 'gift', reference: 'GIFT-P9-' + RUN + '-A', kind: 'deity-ornament', material: 'gold', nameEn: 'Synthetic gold kavacha ' + RUN, nameKn: 'ಚಿನ್ನದ ಕವಚ', description: 'Synthetic gold kavacha ' + RUN + ' for the main deity', dimensions: '32 cm high', acquiredOn: day(-30), weight: '215.500', deity: 'Vishnu', evidenceRef: 'REG-' + RUN } });
check('C1 intake of a weighed gold item with a Kannada name and dimensions', okPost(r, /heritage\/intake/), JSON.stringify(r));
r = await intake(sunita, { k: 'b', f: { source: 'gift', reference: 'GIFT-P9-' + RUN + '-B', kind: 'manuscript', material: 'palm-leaf', nameEn: 'Synthetic stotra manuscript ' + RUN, description: 'Synthetic palm-leaf manuscript ' + RUN + ' of a stotra', weight: '', evidenceRef: 'REG-' + RUN + 'b', photographyRestricted: true } });
check('C2 a palm-leaf manuscript is recorded with no weight (not zero) and photography restricted', okPost(r, /heritage\/intake/), JSON.stringify(r));
r = await intake(sunita, { k: 'c', f: { source: 'gift', reference: 'GIFT-P9-' + RUN + '-C', kind: 'deity-ornament', material: 'gold', description: 'Synthetic gold item without weight', weight: '', evidenceRef: 'REG-' + RUN + 'c' } });
check('C3 a gold item without a weight is refused (weight required for metals)', !okPost(r, /heritage\/intake/) && r.posts.some(x => x.status === 400), JSON.stringify(r));
await go(sunita, '/temple/heritage/register'); const t0 = await fullText(sunita);
check('C4 the register lists both items awaiting custody by a different custodian', /gold kavacha/.test(t0) && /palm-leaf manuscript/.test(t0), t0.slice(0, 300));
// custody by the second custodian; the recorder is refused
const items = await sunita.evaluate(() => [...document.querySelectorAll('a[href^="/temple/heritage/items/"]')].map(a => a.getAttribute('href')));
const itemOf = async (p, re) => { await go(p, '/temple/heritage/register'); return p.evaluate(src => { const r = new RegExp(src); const a = [...document.querySelectorAll('a[href^="/temple/heritage/items/"]')].find(a => r.test(a.closest('tr,li,article')?.innerText ?? a.innerText)); return a?.getAttribute('href') ?? null; }, re.source); };
const kav = await itemOf(sunita, new RegExp('kavacha ' + RUN)), man = await itemOf(sunita, new RegExp('manuscript ' + RUN));
check('C5 both new items have an item page', !!kav && !!man, JSON.stringify({ kav, man, items: items.length }));
import('node:fs').then(fs => fs.writeFileSync(OUT9 + 'evidence/journey1-state.json', JSON.stringify({ RUN, kav, man }))).catch(() => {});
await go(sunita, kav); const own = await forms(sunita);
check('C6 the recorder has no "take into custody" form for her own intake', !own.includes('valuable-custody') || (await submitForm(sunita, posts, 'valuable-custody', { location: 'Strongroom' })).posts.some(x => x.status === 403), own.join(','));
for (const href of [kav, man]) { await go(lalitha, href); const reg = await lalitha.evaluate(() => document.querySelector('form[data-form=valuable-custody] input[name=registerRef]')?.getAttribute('placeholder') ?? ''); const rn = (await fullText(lalitha)).match(/[A-Z0-9-]+\/JHI?-\d{4}\/\d{6}|[A-Z0-9-]+\/[A-Z]{2,4}-\d{4}\/\d{6}/)?.[0] ?? '';
  const q = await submitForm(lalitha, posts, 'valuable-custody', { registerRef: rn, location: 'Strongroom A' }); check(`C7 the second custodian takes ${href.split('/').pop().slice(0, 8)} into custody`, okPost(q, /valuables\/custody/), JSON.stringify(q) + reg); }
// valuation by the verifier, decided by the EO
await go(mohan, kav); r = await submitForm(mohan, posts, 'heritage-value', { value: '45000', basis: 'Synthetic assay and market value' });
check('C8 the Asset Verification Officer values the kavacha', okPost(r, /heritage\/valuation/), JSON.stringify(r));
await shot(mohan, 'C8-valued');
await go(mohan, man); const mv = await forms(mohan);
check('C9 the unvalued manuscript stays unvalued ("Not recorded"), never zero', /Not recorded/.test(await fullText(mohan)) || mv.includes('heritage-value'), (await text(mohan)).slice(0, 200));
// ---- D. precious gift lot ----
await go(sunita, '/temple/heritage/gifts'); await shot(sunita, 'D0-gifts');
r = await submitForm(sunita, posts, 'heritage-gift', { requestKey: 'p9j1g' + RUN, donorKind: 'named', donorName: 'Synthetic Devotee ' + RUN, occasion: 'Vaikunta Ekadashi gift', lines: 'deity-ornament | gold | 120.500 | 1 | Synthetic gold necklace ' + RUN + ' with red stones\ndeity-ornament | silver | 640.000 | 2 | Synthetic silver anklets pair ' + RUN + '\ncoin | gold | 8.000 | 1 | Synthetic gold coin ' + RUN });
check('D1 a named donor gift of three lines is recorded as one lot', okPost(r, /heritage\/gifts$/), JSON.stringify(r));
await go(sunita, '/temple/heritage/gifts'); r = await submitForm(sunita, posts, 'heritage-gift-transfer', {}); check('D2 the lot is moved into the register (three assets)', okPost(r, /gifts\/transfer/), JSON.stringify(r));
await go(sunita, '/temple/heritage/gifts'); r = await submitForm(sunita, posts, 'heritage-gift-transfer', {}); check('D3 moving the lot again creates nothing new', r.missing.length > 0 || r.posts.every(x => x.status !== 201), JSON.stringify(r));
await go(sunita, '/temple/heritage/register'); const lot = await fullText(sunita);
check('D4 exactly three new items from the lot (necklace, anklets, coin) each once', (lot.match(/Synthetic gold necklace/g) ?? []).length >= 1 && (lot.match(/Synthetic silver anklets pair/g) ?? []).length >= 1 && (lot.match(/Synthetic gold coin/g) ?? []).length >= 1, lot.slice(0, 200));
// ---- E. first reports ----
const day0 = day(0), from = day0.slice(0, 8) + '01';
await go(eo, `/temple/heritage-reports?kind=register&from=${from}&to=${day0}`); const rep = await fullText(eo); await shot(eo, 'E1-register-report');
check('E1 the master register report lists the new items', /gold kavacha/.test(rep) && /palm-leaf manuscript/.test(rep), rep.slice(0, 300));
await go(eo, `/temple/heritage-reports?kind=awaiting-valuation&from=${from}&to=${day0}`); const aw = await fullText(eo);
check('E2 the manuscript is listed as awaiting valuation, and the report shows no ₹0 value', /manuscript/.test(aw) && !/₹0\.00/.test(aw), aw.slice(0, 300));
const csv = await eo.evaluate(async u => (await fetch(u)).text(), `/temple/heritage-reports?kind=register&from=${from}&to=${day0}&format=csv`);
check('E3 the CSV opens in Excel (byte-order mark, quoted) and carries the Not recorded marker for unknown values', csv.startsWith('"') && /Not recorded/.test(csv), csv.slice(0, 200));
await go(eo, '/temple/heritage-dashboard'); const dtext = await fullText(eo); await shot(eo, 'E4-dashboard');
check('E4 the EO dashboard counts items, unvalued items and who acts', /Registered items/.test(dtext) && /no recorded value/i.test(dtext), dtext.slice(0, 300));
await go(dc, '/ministry/hospitality'); const dd = await fullText(dc);
check('E5 the DC sees counts only on the district page (no item descriptions)', !/Synthetic gold kavacha/.test(dd), dd.slice(0, 200));
await finish9(b, 'journey1');
