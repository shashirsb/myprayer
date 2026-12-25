// Red Team Phase 5, journey 2 (browser only): guest houses, kinds of room, room numbers and nightly price proposals (J02 + start of J03).
// Needs journey1 first. Writes red-team/phase5/shots/j2-*.png and journey2-report.json
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 200)); };
const shot = (p, n) => shot0(p, 'j2-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs); watch(arjun); watch(lakshmi);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const submit = async (p, sel) => { posts.length = 0; await p.$eval(sel + ' button[type=submit]', e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2400); return posts.slice(); };
const today = istDay(new Date());
const setup = '/temple/accommodation/setup';

await go(lakshmi, setup); check('S1 the receptionist (Lakshmi, cashier) cannot set up rooms', !(await lakshmi.$('form[data-form=facility-create]')), (await text(lakshmi)).slice(0, 200));
for (const [name, loc] of [['Saraswathy Guest House', 'Next to the main gate'], ['Vishnu Pilgrim Lodge', 'Behind the temple tank']]) {
  await go(arjun, setup); if (!(await arjun.$('form[data-form=facility-create]'))) await arjun.evaluate(() => [...document.querySelectorAll('summary,a,button')].find(e => /Add another guest house/.test(e.innerText))?.click());
  await fill(arjun, 'form[data-form=facility-create] input[name=name]', name); await fill(arjun, 'form[data-form=facility-create] input[name=location]', loc);
  const r = await submit(arjun, 'form[data-form=facility-create]'); check(`S2 administrator adds guest house ${name}`, r.some(x => x.status < 300 && /facilities/.test(x.url)), JSON.stringify(r));
}
await go(arjun, setup); await shot(arjun, 'S1-two-guest-houses');
await go(arjun, setup); const dup = await (async () => { await fill(arjun, 'form[data-form=facility-create] input[name=name]', 'Saraswathy Guest House'); await fill(arjun, 'form[data-form=facility-create] input[name=location]', 'Behind the kitchen'); return submit(arjun, 'form[data-form=facility-create]'); })();
check('S3 a duplicate guest house name is refused with name_taken', dup.some(x => x.status === 409 && /name_taken/.test(JSON.stringify(x))), JSON.stringify(dup));
const types = [['Saraswathy Guest House', 'Standard', 4, 2, 'paid'], ['Saraswathy Guest House', 'Family', 2, 4, 'paid'], ['Vishnu Pilgrim Lodge', 'Basic', 3, 2, 'paid'], ['Vishnu Pilgrim Lodge', 'Dormitory', 8, 1, 'paid']];
const attrs = { Standard: ['ac', 'room', 'false'], Family: ['ac', 'room', 'true'], Basic: ['non_ac', 'room', 'false'], Dormitory: ['non_ac', 'bed', 'true'] };
for (const [fac, name, units, max, charge] of types) {
  await go(arjun, setup);
  await arjun.$eval('form[data-form=roomtype-create] select[name=facility]', (s, f) => { const o = [...s.options].find(o => o.text.includes(f)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, fac);
  await fill(arjun, 'form[data-form=roomtype-create] input[name=name]', name); await fill(arjun, 'form[data-form=roomtype-create] input[name=units]', String(units)); await fill(arjun, 'form[data-form=roomtype-create] input[name=maxGuests]', String(max));
  const [cl, sold, acc] = attrs[name];
  await arjun.$eval('form[data-form=roomtype-create]', (f, [c, s, a]) => { f.querySelector('select[name=climate]').value = c; f.querySelector('select[name=sold]').value = s; f.querySelector('select[name=accessible]').value = a; }, [cl, sold, acc]);
  const r = await submit(arjun, 'form[data-form=roomtype-create]'); check(`S4 administrator adds kind of room ${fac} / ${name} (${units} x ${max})`, r.some(x => x.status < 300 && /room-types/.test(x.url)), JSON.stringify(r));
}
await go(arjun, setup); await shot(arjun, 'S2-kinds-of-room');
const bad = [['Standard', '0', '2'], ['Standard', '3', '0']]; // invalid capacity
for (const [name, units, max] of bad) { await go(arjun, setup); await fill(arjun, 'form[data-form=roomtype-create] input[name=name]', name + ' bad'); await fill(arjun, 'form[data-form=roomtype-create] input[name=units]', units); await fill(arjun, 'form[data-form=roomtype-create] input[name=maxGuests]', max);
  const r = await submit(arjun, 'form[data-form=roomtype-create]'); check(`S5 invalid capacity (rooms ${units}, guests ${max}) is refused`, r.every(x => x.status >= 400) , JSON.stringify(r)); }
const labels = { Standard: '101,102,103,104', Family: '201,202', Basic: '1,2,3', Dormitory: 'D1,D2,D3,D4,D5,D6,D7,D8' };
for (const [name, l] of Object.entries(labels)) {
  await go(arjun, setup);
  const ok = await arjun.$eval('form[data-form=rooms-add] select[name=roomType]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); if (!o) return false; s.value = o.value; return true; }, name).catch(() => false);
  if (!ok) { check(`S6 room numbers for ${name}: kind offered`, false, 'not offered'); continue; }
  await fill(arjun, 'form[data-form=rooms-add] input[name=labels], form[data-form=rooms-add] textarea[name=labels]', l);
  const r = await submit(arjun, 'form[data-form=rooms-add]'); check(`S6 administrator numbers the ${name} rooms (${l})`, r.some(x => x.status < 300 && /rooms\/bulk/.test(x.url)), JSON.stringify(r));
}
await go(arjun, setup); await shot(arjun, 'S3-rooms-numbered');
{ const t = await text(arjun); check('S7 setup page shows every kind of room with its price status', /Standard/.test(t) && /Dormitory/.test(t) && /No price yet/.test(t), t.slice(0, 300)); }
const prices = { Standard: 300, Family: 600, Basic: 200, Dormitory: 150 };
for (const [name, amt] of Object.entries(prices)) {
  await go(arjun, setup);
  const ok = await arjun.$eval('form[data-form=rate-propose] select[name=target]', (s, n) => { const o = [...s.options].find(o => o.text.startsWith(n)); if (!o) return false; s.value = o.value; return true; }, name).catch(() => false);
  if (!ok) { check(`P1 price proposal for ${name}: kind offered`, false, 'not offered'); continue; }
  await fill(arjun, 'form[data-form=rate-propose] input[name=amount]', String(amt)); await fill(arjun, 'form[data-form=rate-propose] input[name=effectiveFrom]', today); await fill(arjun, 'form[data-form=rate-propose] [name=reason]', 'Opening synthetic test price for ' + name);
  const r = await submit(arjun, 'form[data-form=rate-propose]'); check(`P1 administrator proposes ₹${amt} per night for ${name}`, r.some(x => x.status < 300 && /hospitality\/rates/.test(x.url)), JSON.stringify(r));
}
await go(arjun, setup); await shot(arjun, 'P1-prices-proposed');
writeFileSync(new URL('../../../../red-team/phase5/journey2-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
