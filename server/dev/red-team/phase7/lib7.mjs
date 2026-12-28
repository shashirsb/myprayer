// Shared helpers for the Red Team Phase 7 (Food and Prasada) browser journeys. Same helpers as Phase 3/5, evidence in red-team/phase7/.
import { mkdirSync, writeFileSync } from 'node:fs';
export * from '../phase3/lib3.mjs';
import { shot as shot3, pw, logins, base, wait, text, fill, launch, newPage, signIn } from '../phase3/lib3.mjs';
export const OUT7 = process.env.OUT ?? new URL('../../../../red-team/phase7/shots/', import.meta.url).pathname; mkdirSync(OUT7, { recursive: true });
export const shot = (p, n) => p.screenshot({ path: OUT7 + n + '.png' });
export const istDay = d => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const day = n => istDay(new Date(Date.now() + n * 86400e3));
// The two employees the golden gets in Phase 7 (approved by ChatGPT): Storekeeper (asset-custodian) and Procurement Officer (procurement-officer). Synthetic names only.
export const people6 = {
  sunita: { name: 'Sunita Pai', login: 'syn-sunita-pai', mobile: '9000000071', temp: 'Orchid-Basalt-Meadow-2841!', pass: 'Lantern-Cedar-Fjord-7715!', roles: ['asset-custodian'] },
  prakash: { name: 'Prakash Hebbar', login: 'syn-prakash-hebbar', mobile: '9000000072', temp: 'Garnet-Willow-Summit-9053!', pass: 'Marigold-Slate-Brook-3368!', roles: ['procurement-administrator'] },
};
// Phase 6 employees (already on the golden): needed here to sign in as the Kitchen In-Charge.
const earlier = { kiran: { login: 'syn-kiran-shetty', pass: 'Cardamom-Slate-River-4417!' }, devaraj: { login: 'syn-devaraj-naik', pass: 'Jasmine-Copper-Hill-6392!' } };
for (const [k, v] of Object.entries(earlier)) { logins[k] = v.login; pw[k] = v.pass; }
for (const [k, v] of Object.entries(people6)) { logins[k] = v.login; pw[k] = v.pass; }
export const results = [], errs = [];
export const mkCheck = (tag) => (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 200)); };
export const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
export const watch = (p, posts) => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => "")).slice(0, 6000) }); });
export const finish = async (b, name) => { writeFileSync(new URL(`../../../../red-team/phase7/evidence/${name}-report.json`, import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
  console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); };
// Fill one form by its data-form id (inputs, selects, checkboxes, textareas by name), press its submit button and return the /v1 POSTs it caused.
export const submitForm = async (p, posts, formId, values = {}, { nth = 0, wait: ms = 2500 } = {}) => {
  posts.length = 0;
  const miss = await p.evaluate((formId, values, nth) => {
    const f = [...document.querySelectorAll(`form[data-form="${formId}"], form[data-form=${formId}]`)][nth]; if (!f) return ['no form ' + formId]; const missing = [];
    for (const [k, v] of Object.entries(values)) { const el = f.querySelector(`[name="${k}"]`); if (!el) { missing.push(k); continue; }
      if (el.type === 'checkbox') el.checked = !!v; else if (v && typeof v === 'object' && 'text' in v) { const o = [...el.options].find(o => o.text.startsWith(v.text)); if (!o) { missing.push(k + '=' + v.text); continue; } el.value = o.value; } else el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    f.scrollIntoView({ block: 'center' }); (f.querySelector('button[type=submit]') ?? f.querySelector('button'))?.click(); return missing; }, formId, values, nth);
  await wait(ms); return { missing: miss, posts: posts.slice() };
};
export const okPost = (r, re) => r.posts.some(x => x.status < 300 && re.test(x.url));
export const forms = p => p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form')));
// Index (for submitForm's nth) of the form with this data-form id inside the section whose text matches the pattern; the visible text of the whole page including drawers.
export const formIndex = (p, formId, re) => p.evaluate((formId, src) => { const r = new RegExp(src); const all = [...document.querySelectorAll(`form[data-form="${formId}"]`)];
  return all.findIndex(f => { let n = f; for (let i = 0; i < 5 && n; i++, n = n.parentElement) if (['TR', 'LI', 'SECTION'].includes(n.tagName) || n.classList?.contains('pc-col')) return r.test(n.innerText); return false; }); }, formId, re.source);
export const fullText = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
