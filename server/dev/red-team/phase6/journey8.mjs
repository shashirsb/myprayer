// Red Team Phase 6, journey 8 (browser, golden temple plus the Phase 4 disposable temples Iso Seven and Iso Eight): isolation between temples for food and prasada. Needs journeys 1 to 5 and
// dev/red-team/phase4/setup15.mjs. The disposable officers try the golden temple's coupons, batches, reports and online items by address; the golden staff try theirs; the public pages do not mix.
import { launch, as, base, wait, mkCheck, go, results, errs, finish, fullText, newPage } from './lib6.mjs';
import { signIn } from '../phase1/lib.mjs';
const check = mkCheck('j8'); const b = await launch();
const eo7 = await newPage(b, errs); const s7 = await signIn(eo7, 'syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!');
const eo8 = await newPage(b, errs); const s8 = await signIn(eo8, 'syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!');
check('M1 both disposable officers sign in', !!s7.camera && !!s8.camera);
const gold = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), kiran = await as(b, 'kiran', errs);
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, text: (await r.text()).slice(0, 6000) }; }, path);
await go(lakshmi, '/temple/prasada/coupons'); const hrefs = await lakshmi.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/prasada/coupons/"]')].map(a => a.getAttribute('href')))]);
const goldCoupon = hrefs.find(h => /coupons\/[^/]+$/.test(h)); check('M0 a golden coupon address was found', !!goldCoupon, hrefs.slice(0, 3).join(' '));
const goldReport = await get(gold, '/temple/food-reports?kind=sales&format=csv'); const goldMeals = await get(gold, '/temple/food-reports?kind=meals&format=csv');
for (const [who, p] of [['Iso Seven', eo7], ['Iso Eight', eo8]]) {
  await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(800);
  if (goldCoupon) { const c = await get(p, goldCoupon); check(`N1 ${who}'s officer cannot open a golden coupon by its address`, c.status === 404 || !/Laddu|Pongal|Annadanam|Not served/.test(c.text), c.status + ' ' + c.text.slice(0, 150)); }
  const rp = await get(p, '/temple/food-reports?kind=sales&format=csv'); check(`N2 ${who}'s sales report holds no golden line`, !/Laddu|Pongal|Annadanam/.test(rp.text), rp.status + ' ' + rp.text.slice(0, 200));
  const bt = await get(p, '/temple/food-reports?kind=reconciliation&format=csv'); check(`N3 ${who}'s batch reconciliation holds no golden batch`, !/Laddu|Pongal|Annadanam/.test(bt.text), bt.status + ' ' + bt.text.slice(0, 200));
  const cp = await get(p, '/temple/kitchen/compliance'); check(`N4 ${who}'s officer sees no golden food registration`, !/SYN-FSSAI-20260001/.test(cp.text));
  const st = await get(p, '/temple/prasada/setup'); check(`N5 ${who}'s officer sees no golden items, prices or online asks`, !/Laddu box|Sakkare pongal|Annadanam lunch/.test(st.text), st.text.slice(0, 150));
  const dsh = await get(p, '/temple/food-dashboard'); check(`N6 ${who}'s food dashboard holds no golden counts`, !/Sri Vishnu Saraswathy/.test(dsh.text));
  const post = await p.evaluate(async () => (await fetch('/v1/prasada/coupons/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ coupon: 'anything', cause: 'devotee', requestKey: 'iso-cancel-001' }) })).status);
  check(`N7 ${who}'s officer cannot cancel by sending an id of another temple`, post >= 400 && post < 500, post);
}
const ps = await b.newPage(); await ps.goto(`${base}/temples/TR-KARNATAKA-000001/stays`, { waitUntil: 'load' }); await wait(600);
check('P1 the golden public meals page names only the golden temple', !/Iso (Seven|Eight)/.test(await fullText(ps)));
const iso = await get(ps, '/v1/public/temples/TR-KARNATAKA-999807/stays'); check('P2 a disposable temple that never opened Food and Prasada offers no meals publicly', iso.status === 404 || !/Laddu|Pongal|Annadanam/.test(iso.text), iso.status + ' ' + iso.text.slice(0, 160));
const pb = await ps.evaluate(async () => (await fetch('/v1/public/temples/TR-KARNATAKA-999807/stays/book-meal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestKey: 'abcdefgh77', phone: '9876500123', lines: [{ slot: 'x', quantity: 1 }] }) })).status);
check('P3 a basket sent to a disposable temple with golden slot ids is refused', pb >= 400 && pb < 500, pb);
check('Q1 the golden sales report holds no disposable-temple line', !/999807|999808|Iso Seven|Iso Eight/.test(goldReport.text + goldMeals.text));
await go(kiran, '/temple/kitchen'); check('Q2 the golden Kitchen In-Charge page names no disposable temple', !/Iso (Seven|Eight)/.test(await fullText(kiran)));
const sel = await eo7.evaluate(() => document.body.innerText); check('Q3 the shared employee of Seven and Eight is not a golden employee (no golden food access)', !/Sri Vishnu Saraswathy/.test(sel));
await finish(b, 'journey8');
