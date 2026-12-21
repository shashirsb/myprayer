// Red Team Phase 2 journey 5 (browser, DISPOSABLE): the administrator proposes, the EO approves, the EO removes. Uses a throwaway person
// (syn-test-leaver) that dev/red-team/discard-disposable.mjs --phase2 removes again, so the golden workforce stays at five people.
import { launch, newPage as newPage0, signIn, base, wait } from '../phase1/lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 300) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 300)}`); };
const b = await launch(); const errs = [];
const newPage = async () => { const p = await newPage0(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const body = p => p.evaluate(() => document.body.innerText);
const pwEo = 'Synthetic-EO-Pass-2026!'; const pwAdmin = process.env.ARJUN_PW ?? 'Banyan-Copper-Lake-5530!';
const eo = await newPage(); await signIn(eo, 'syn-meera-rao', pwEo);
const arjun = await newPage(); const sa = await signIn(arjun, 'syn-arjun-hegde', pwAdmin); check('D01', 'Administrator signs in', /\/temple/.test(sa.url), sa.url);
// 1. Arjun adds a throwaway worker: it goes to the EO
await arjun.goto(base + '/temple/users/new', { waitUntil: 'load' }); await wait(900);
await arjun.type('input[name=name]', 'Test Leaver'); await arjun.type('input[name=mobile]', '9845012399');
await arjun.$eval('input[name=login]', el => { el.value = 'syn-test-leaver'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await arjun.type('input[name=password]', 'Orchid-Basalt-Tide-7712x');
await arjun.$eval('input[name="roles[]"][value="hundi-counter"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
const btn = await arjun.$eval('form[data-form=user-add] button[type=submit]', el => el.textContent.trim()); check('D02', 'For an administrator the button says "Send to the EO", not "Add the person"', /Send to the EO/.test(btn), btn);
await arjun.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
await arjun.screenshot({ path: OUT + 'd02-admin-sent-to-eo.png' });
// 2. waiting for the EO; the administrator has no approve button and a direct call is refused
await arjun.goto(base + '/temple/users', { waitUntil: 'load' }); await wait(1000);
const aTxt = await body(arjun); check('D03', 'The administrator sees the request waiting, with no Approve button', /Test Leaver/.test(aTxt) && !(await arjun.$('form[data-form=user-approve]')), aTxt.slice(0, 200));
const reqId = await eo.goto(base + '/temple/users', { waitUntil: 'load' }).then(() => wait(1000)).then(() => eo.$eval('[data-user-request]', el => el.getAttribute('data-user-request')).catch(() => null));
check('D04', 'The EO sees the request as a card to decide', !!reqId, (await body(eo)).slice(0, 200));
await eo.screenshot({ path: OUT + 'd04-eo-request-card.png' });
const direct = await arjun.evaluate(async id => { const r = await fetch('/v1/roster/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: id }) }); return { status: r.status, body: await r.text() }; }, reqId);
check('D05', 'Administrator calling "approve" directly is refused (cannot approve what they sent)', direct.status >= 400, JSON.stringify(direct).slice(0, 200));
// 3. the EO approves in the page
await eo.$eval('form[data-form=user-approve] input[name=confirm]', () => {}).catch(() => {});
await eo.click('[data-user-request] form[data-form=user-approve] button[type=submit]'); await wait(2800);
await eo.goto(base + '/temple/users', { waitUntil: 'load' }); await wait(900);
const after = await body(eo); check('D06', 'After the EO approves, Test Leaver appears as an active person with the role', /Test Leaver/.test(after) && !(await eo.$('[data-user-request]')), after.slice(0, 300));
// 4. removal needs the EO and own password; then no roles remain, history stays
const href = await eo.evaluate(() => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes('Test Leaver')); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; });
await eo.goto(base + href, { waitUntil: 'load' }); await wait(900);
check('D07', 'The EO\'s page for the worker offers "Remove this person"', !!(await eo.$('form[data-form=user-remove]')), '');
await eo.type('form[data-form=user-remove] [name=confirm]', 'definitely not my password'); await eo.click('form[data-form=user-remove] button[type=submit]'); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2200);
check('D08', 'Removal with a wrong confirmation password is refused', /not your password/i.test(await eo.evaluate(() => document.querySelector('form[data-form=user-remove] [data-form-error]')?.innerText ?? '')), '');
await eo.$eval('form[data-form=user-remove] [name=confirm]', el => { el.value = ''; });
await eo.type('form[data-form=user-remove] [name=confirm]', pwEo); await eo.click('form[data-form=user-remove] button[type=submit]'); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
await eo.goto(base + href, { waitUntil: 'load' }); await wait(900); const gone = await body(eo);
check('D09', 'After removal the person has no active role and the history still shows what happened', !/Remove this person/.test(gone) && /History/.test(gone), gone.slice(0, 400));
await eo.screenshot({ path: OUT + 'd09-after-removal.png' });
writeFileSync(new URL('../../../../red-team/phase2/journey5-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 10).join('\n')); await b.close(); process.exit(fail ? 1 : 0);
