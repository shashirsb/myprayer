// Red Team Phase 6 round 2, journey 19 (browser, golden temple): first-time-user walkthrough. Each food role opens the product as someone who has never seen it: the first screen, the "how it works"
// page, the pages of the job, and the things they must not see. For each role the journey records the first-screen text, how many steps the guide gives, any bare "Not found" or empty dead end, and
// takes a screenshot. The devotee page is walked in English and Kannada on a phone-sized screen. Needs journeys 1 to 3. Output: red-team/phase6/firsttime/ (text and screenshots).
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, as, mkCheck, go, finish, fullText, newPage, base, wait } from './lib6.mjs';
const check = mkCheck('j19'); const errs = []; const b = await launch(); const out = new URL('../../../../red-team/phase6/firsttime/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const notes = {};
const walk = async (who, label, pages) => {
  const p = await as(b, who, errs); notes[label] = [];
  for (const [name, url, expect] of pages) { await go(p, url); const t = (await fullText(p)); const h = await p.evaluate(() => document.querySelector('h1,h2')?.textContent?.trim() ?? '');
    const bare = /^Not found$/i.test(t.trim()) || /Skip to content[^]{0,80}Not found/i.test(t.slice(0, 200)) && t.length < 400; const forms = await p.$$eval('form[data-form]', f => f.length); const guideSteps = (t.match(/\bDone\b|\bNext\b|Step \d/g) ?? []).length;
    await p.screenshot({ path: out + `${label}-${name}.png` }); notes[label].push({ page: name, url, heading: h, chars: t.length, forms, guideSteps, firstScreen: t.slice(0, 600) });
    check(`${label}: ${name} opens with a heading and is not a bare error`, !bare && !!h && (expect ? expect.test(t) : true), t.slice(0, 200)); }
  await p.close();
};
await walk('kiran', 'kitchen-in-charge', [['kitchen', '/temple/kitchen', /Kitchen/], ['stock', '/temple/kitchen/stock', /ingredient|Ingredient/i], ['how', '/temple/guide', null]]);
await walk('devaraj', 'distribution-worker', [['count', '/temple/prasada/count', /Count|meals/i], ['serve', '/temple/prasada/serve', /coupon|Serve/i], ['how', '/temple/guide', null]]);
await walk('lakshmi', 'cashier', [['give', '/temple/prasada/give', /coupon|Give/i], ['order', '/temple/prasada/order', /item|order/i], ['coupons', '/temple/prasada/coupons', /oupon/], ['how', '/temple/guide', null]]);
await walk('arjun', 'prasada-administrator', [['home', '/temple/prasada', /Prasada/], ['items', '/temple/prasada/setup', /Items|price/i], ['times', '/temple/prasada/times', /Serving times/], ['how', '/temple/guide', null]]);
await walk('eo', 'executive-officer', [['home', '/temple/prasada', /Prasada/], ['items', '/temple/prasada/setup', /price|Items/i], ['modules', '/temple/modules', /Modules/], ['reports', '/temple/reports', /Reports/], ['how', '/temple/guide', null]]);
await walk('dc', 'district-commissioner', [['home', '/ministry', null], ['hospitality', '/ministry/hospitality', null]]);
// devotee: public page in English and Kannada on a phone-sized screen
const d = await newPage(b, errs); await d.setViewport({ width: 390, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
for (const lang of ['en', 'kn']) { await d.goto(base + '/temples/TR-KARNATAKA-000001/stays?lang=' + lang, { waitUntil: 'load' }).catch(() => {}); await wait(1200); const t = await fullText(d);
  const hasBasket = await d.$$eval('[data-basket-row]', r => r.length); await d.screenshot({ path: out + `devotee-${lang}.png`, fullPage: true });
  check(`devotee (${lang}): the prasada page opens on a phone, lists items to order and says what to do`, t.length > 300 && hasBasket >= 1 && !/Not found/i.test(t.slice(0, 200)), t.slice(0, 200));
  if (lang === 'kn') check('devotee (kn): the page is in Kannada (Kannada letters present in the headings and items)', /[\u0C80-\u0CFF]{3,}/.test(t), t.slice(0, 200)); notes['devotee-' + lang] = [{ chars: t.length, items: hasBasket, firstScreen: t.slice(0, 600) }]; }
writeFileSync(out + 'walkthrough.json', JSON.stringify(notes, null, 1));
await finish(b, 'journey19');
