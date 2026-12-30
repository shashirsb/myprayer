// Helpers shared by the Phase 8 disposable-temple journeys (14 multi-temple Rituals, 15 Executive Officer replacement). Both run on Iso Seven and Iso Eight (phase4/setup15) and are removed with discard-disposable.mjs --phase4.
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
export { launch, newPage, signIn, dcPassword, base, wait };
export const T7 = 'kar-tm999807', T8 = 'kar-tm999808';
export const LABEL = { [T7]: 'Iso Seven', [T8]: 'Iso Eight' };
export const P = {
  eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], sh: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'],
  c7: ['syn-iso-cash7', 'Pepper-Violet-Dune-9704d!'], c8: ['syn-iso-cash8', 'Pepper-Violet-Dune-9708h!'], pr7: ['syn-iso-priest7', 'Pepper-Violet-Dune-9705e!'], pr8: ['syn-iso-priest8', 'Pepper-Violet-Dune-9706f!'],
};
export const NEWP = {
  c8: { name: 'Iso Eight Cashier', login: 'syn-iso-cash8', temp: 'Pepper-Violet-Dune-Temp-9708x', next: P.c8[1], mobile: '9000001708' },
  pr7: { name: 'Iso Seven Priest', login: 'syn-iso-priest7', temp: 'Pepper-Violet-Dune-Temp-9705x', next: P.pr7[1], mobile: '9000001705' },
  pr8: { name: 'Iso Eight Priest', login: 'syn-iso-priest8', temp: 'Pepper-Violet-Dune-Temp-9706x', next: P.pr8[1], mobile: '9000001706' },
};
export function kit14(b, errs, posts) {
  const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); }); return p; };
  const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
  const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
  const opts = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => [o.value, o.textContent.trim(), o.selected]) : null; });
  const here = async p => { const o = await opts(p); return o?.find(x => x[2])?.[1] ?? null; };
  const pick = async (p, label) => { await p.evaluate(w => { [...document.querySelectorAll('label.role-card')].find(e => e.innerText.includes(w))?.click(); }, label); await wait(800); await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/i.test(e.innerText))?.click()); await wait(3000); };
  const login = async (who, label = 'Synthetic Iso Seven') => { const p = await mk(); await signIn(p, ...P[who]); await wait(1500); if (!/\/temple/.test(p.url())) await pick(p, label); return p; };
  const switchTo = async (p, label) => { await go(p, '/temple'); const cur = await here(p); if (cur && cur.includes(label)) return true; const o = await opts(p); const t = o?.find(x => x[1].includes(label)); if (!t) return false; await p.select('[data-temple-switcher] select', t[0]); await wait(3000); return !!(await here(p))?.includes(label); };
  const api = async (p, path, obj, tries = 3) => { try { return await api1(p, path, obj); } catch (e) { if (tries > 1 && /Failed to fetch|context|Execution|detached|navigat/i.test(String(e))) { await wait(2500); await go(p, p.url().includes('/ministry') ? '/ministry' : '/temple'); return api(p, path, obj, tries - 1); } throw e; } };
  const api1 = async (p, path, obj) => { if (!p.url().startsWith(base) || /sign-in/.test(p.url())) await go(p, '/temple'); await wait(300); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, obj ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' } : { credentials: 'same-origin' }); const text = await r.text().catch(() => ''); let j = {}; try { j = JSON.parse(text); } catch {} return { status: r.status, text: text.slice(0, 600), j }; }, path, obj); return r; };
  const changePassword = async (pp) => { const q = await mk(); await signIn(q, pp.login, pp.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length < 2) { await q.close(); return; } await i[0].type(pp.temp); await i[1].type(pp.next); if (i[2]) await i[2].type(pp.next); await q.click('button[type=submit]'); await wait(2500); await q.close(); };
  const photo = async (page, pp) => { await go(page, '/temple/users');
    const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, pp.name);
    if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return true;
    const jpg = `/tmp/face-${pp.login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
    await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...pp.login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
    await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
    const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return true; };
  const addPerson = async (page, pp, roles) => { await go(page, '/temple/users/new'); await page.type('input[name=name]', pp.name); await page.type('input[name=mobile]', pp.mobile); await fill(page, 'input[name=login]', pp.login); await page.type('input[name=password]', pp.temp);
    for (const r of roles) await page.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.click('form[data-form=user-add] button[type=submit]'); await wait(2800); };
  const grant = async (eo, login, roles, station) => { await go(eo, '/temple/users/' + login);
    for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {});
    if (station) await eo.select('select[name="station.cashier"]', station).catch(() => {});
    return click(eo, 'form[data-form=user-roles] button[type=submit]'); };
  return { mk, go, fill, click, opts, here, pick, login, switchTo, api, changePassword, photo, addPerson, grant };
}
