// Shared helpers for the Red Team Phase 4 (Fund Collection) browser journeys: the Phase 3 helpers with evidence going to red-team/phase4/shots/.
process.env.OUT ??= new URL('../../../../red-team/phase4/shots/', import.meta.url).pathname;
export * from '../phase3/lib3.mjs';

// ---- Phase 4 helpers ----
import { base as _base, wait as _wait } from '../phase3/lib3.mjs';
import { writeFileSync as _write } from 'node:fs';
export const makeCheck = (results) => (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
export const watchPosts = (posts) => p => p.on('response', async r => { if (['POST', 'PUT'].includes(r.request().method()) && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(_base, ''), body: (await r.text().catch(() => '')).slice(0, 600) }); });
export const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : _base + path, { waitUntil: 'load' }); await _wait(900); };
// Fill the named fields of one form (inputs, selects, radios, textareas), then press its submit button; returns the POSTs it made.
export async function submit(p, posts, formSel, fields = {}, wait = 2500) {
  await p.evaluate((formSel, fields) => {
    const f = document.querySelector(formSel); if (!f) throw new Error('no form ' + formSel);
    for (const [k, v] of Object.entries(fields)) {
      const els = [...f.querySelectorAll('[name="' + k + '"]')]; if (!els.length) throw new Error('no field ' + k + ' in ' + formSel);
      const radio = els.find(e => e.type === 'radio'); if (radio) { const t = els.find(e => e.value === String(v)); if (!t) throw new Error('no radio value ' + v); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); continue; }
      const e = els[0]; if (e.type === 'checkbox') { e.checked = !!v; } else e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, formSel, fields);
  posts.length = 0;
  await p.$eval(formSel + ' button[type=submit]', e => { e.scrollIntoView({ block: 'center' }); e.click(); });
  await _wait(wait); return posts.slice();
}
export const ok = (r, re) => r.some(x => x.status < 300 && (!re || re.test(x.url)));
// `expected` lists the refusals the journey provokes on purpose (they show up as console errors); anything else is reported.
export const finish = async (b, results, errs, report, expected = []) => {
  const unexpected = errs.filter(e => !/favicon|ERR_ABORTED/.test(String(e)) && !expected.some(re => re.test(String(e))));
  await b.close();
  _write(new URL('../../../../red-team/phase4/' + report, import.meta.url), JSON.stringify({ results, errs: unexpected }, null, 1));
  console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${unexpected.length} unexpected console/network errors`);
};
