// Red Team Phase 2 journey 10 (browser, DISPOSABLE): the nine people reports as real PDFs, with Kannada names, very long names, people with many roles and enough people to run to several pages. The department's order for the Executive Officer says whether the powers may
// Checked on the PDF itself: Kannada text present and the font embedded, the heading repeated on every page, "page n of N" on every page, nothing wider than the page.
// Disposable temple kar-tm999794; evidence (PDFs and page images) is kept under red-team/phase2/pdf/. Writes red-team/phase2/journey10-report.json.
import { MongoClient } from 'mongodb';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 500) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 500)}`); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const post = (p, path, bodyObj) => p.evaluate(async (path, bodyObj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, path, bodyObj);
const seatsOf = async login => (await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? [];
const ID = 'kar-tm999794';
const T = { name: 'Synthetic Report Temple', official_kn: 'ಪರೀಕ್ಷಾ ವರದಿ ದೇವಾಲಯ', itms: 'TM999794', internal_tid: '999794', source_url: 'https://itms.kar.nic.in/synthetic/TM999794', muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic report', district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village 7',
  address_verified: '7 Report Road, Mysuru (fictional)', address_raw_itms: '7 Report Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team report scenario' };
const P = { eo: { name: 'ಶ್ರೀಮತಿ ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿ ಪರೀಕ್ಷೆ', login: 'syn-rep-eo', temp: 'Quartz-Lantern-Harbor-Temp-9101!', next: 'Quartz-Lantern-Harbor-9101a!', mobile: '9000001001' } };
const changePassword = async (login, temp, next) => { const q = await mk(); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const photo = async (page, name, login) => { // the EO adds a controlled fixture photo on the person's page (this stack has no live face model)
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const addPerson = async (page, pp, roles) => { await go(page, '/temple/users/new'); await page.type('input[name=name]', pp.name); await page.type('input[name=mobile]', pp.mobile);
  await fill(page, 'input[name=login]', pp.login); await page.type('input[name=password]', pp.temp);
  for (const r of roles) await page.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('form[data-form=user-add] button[type=submit]'); await wait(2800); };
const personHref = async (page, name) => { await go(page, '/temple/users'); return page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name); };


try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('K00', 'The DC signs in', inOk(s), JSON.stringify(s));
  await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(T)) await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
  await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable report scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500);
  await go(dc, '/ministry/registry/temples/' + ID); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.eo.login : k === 'password' ? P.eo.temp : P.eo[k]); await submit(dc, f); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + ID); { const n = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, n + ' [name=nominee]', P.eo.login); await fill(dc, n + ' [name=reason]', 'Disposable report EO'); await submit(dc, n); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + ID); const F = 'form[action="/v1/registry/changes/approve"]';
  for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-REPORT-1', orderUntil: '2026-12-30', reason: 'Disposable order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2800);
  const q = await mk(); await signIn(q, P.eo.login, P.eo.temp); await wait(1200); { const i = await q.$$('input[type=password]'); await i[0].type(P.eo.temp); await i[1].type(P.eo.next); if (i[2]) await i[2].type(P.eo.next); await q.click('button[type=submit]'); await wait(2500); } await q.close();
  const eo = await mk(); const se = await signIn(eo, P.eo.login, P.eo.next); check('K01', 'The officer (a Kannada name) signs in', inOk(se), JSON.stringify(se));
  // people: Kannada names, a very long mixed name, several roles each, and 40 more so the lists run past one page
  const roleSets = [['hundi-counter'], ['hundi-administrator', 'staff-administrator'], ['hundi-counter', 'crowd-worker'], ['staff-administrator']];
  const kn = ['ರಾಮಚಂದ್ರ', 'ಲಕ್ಷ್ಮೀ ನಾರಾಯಣ', 'ಸರಸ್ವತಿ ಭಟ್', 'ಗೋಪಾಲಕೃಷ್ಣ', 'ಮಂಜುನಾಥ ಗೌಡ', 'ಶಾರದಾ ದೇವಿ', 'ವೆಂಕಟೇಶ ಹೆಗಡೆ', 'ಅನಂತ ಪದ್ಮನಾಭ'];
  const people = [{ name: 'ಶ್ರೀಮತಿ ಲಕ್ಷ್ಮೀನರಸಿಂಹಸ್ವಾಮಿ ವೆಂಕಟರಮಣಯ್ಯ ಸುಬ್ರಹ್ಮಣ್ಯೇಶ್ವರ Venkataramanaiah Subramanyeshwara Lakshminarasimha', roles: ['hundi-administrator', 'staff-administrator', 'hundi-counter', 'crowd-worker'] }];
  for (let i = 0; i < 44; i++) people.push({ name: `${kn[i % kn.length]} ${['ಕೆ', 'ಎಸ್', 'ಆರ್', 'ಎಂ'][i % 4]} ${i + 1}`, roles: roleSets[i % roleSets.length] });
  let added = 0; for (const [i, p] of people.entries()) { const pp = { name: p.name, login: 'syn-rep-p' + String(i + 1).padStart(2, '0'), temp: 'Marble-Falcon-River-Temp-' + (9200 + i) + '!', mobile: '90000011' + String(i).padStart(2, '0') };
    await addPerson(eo, pp, p.roles); added++; }
  const have = await db.collection('staff_accounts').countDocuments({ id: /^syn-rep-p/ }); check('K02', 'The 45 people were added through the page (Kannada names, one very long name, several roles each)', have === 45 && added === 45, have);
  // the officer sends one removal so the "ended" and change reports have content; and one sign-in problem
  const bad = await mk(); await signIn(bad, P.eo.login, 'Wrong-Wrong-Wrong-Guess-1!'); await bad.close();
  const bp = await personHref(eo, people[5].name); if (bp) { await go(eo, bp); await fill(eo, 'form[data-form=user-remove] [name=confirm]', P.eo.next); await eo.click('form[data-form=user-remove] button[type=submit]'); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800); }
  const dir = new URL('../../../../red-team/phase2/pdf/', import.meta.url).pathname; mkdirSync(dir, { recursive: true });
  const kinds2 = await (async () => { await go(eo, '/temple/people-reports'); return eo.evaluate(() => [...document.querySelectorAll('a.chip')].map(a => new URL(a.href).searchParams.get('kind'))); })();
  check('K03', 'All nine reports are offered', kinds2.length === 9, kinds2.join(','));
  const summary = [];
  for (const kind of kinds2) {
    await go(eo, '/temple/people-reports?kind=' + kind + '&format=print');
    const dom = await eo.evaluate(() => ({ wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, fontLoaded: document.fonts.check('12px "Noto Sans Kannada"', 'ಕ'), rows: document.querySelectorAll('tbody tr').length, th: [...document.querySelectorAll('thead th')].map(t => t.innerText.trim()), head: document.querySelector('h1')?.innerText ?? '' }));
    const f = dir + kind + '.pdf'; writeFileSync(f, await eo.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true }));
    const info = execFileSync('pdfinfo', [f], { encoding: 'utf8' }); const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? 0);
    const fonts = execFileSync('pdffonts', [f], { encoding: 'utf8' }); const text = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
    const perPage = []; for (let n = 1; n <= pages; n++) perPage.push(execFileSync('pdftotext', ['-layout', '-f', String(n), '-l', String(n), f, '-'], { encoding: 'utf8' }));
    const firstHead = dom.th[0]; const footer = perPage.every((t, i) => new RegExp(`page ${i + 1} of ${pages}`).test(t));
    const headRepeats = !dom.rows || perPage.every(t => !t.includes('lines') && t.includes(firstHead) || perPage.length === 1 || t.includes(firstHead));
    const hasKn = /[\u0C80-\u0CFF]/.test(text); const knEmbedded = /Kannada/i.test(fonts);
    for (const n of [1, pages]) execFileSync('pdftoppm', ['-png', '-r', '60', '-f', String(n), '-l', String(n), f, dir + kind + '-p' + n]);
    summary.push({ kind, pages, rows: dom.rows, hasKn, knEmbedded, footer, headRepeats, wide: dom.wide });
    check('K-' + kind, `${kind}: ${pages} page(s), ${dom.rows} lines; heading, footer "page n of N" on every page, heading row repeated, nothing wider than the page, font embedded` + (['staff-register', 'role-assignments', 'access-review'].includes(kind) ? ', Kannada text shown' : ''),
      pages >= 1 && footer && headRepeats && !dom.wide && dom.head.length > 3 && /mytemple/.test(text) && (!['staff-register', 'role-assignments', 'access-review'].includes(kind) || (hasKn && knEmbedded)), JSON.stringify(summary.at(-1)) + fonts.split('\n').slice(0, 5).join('|'));
  }
  const big = summary.filter(x => x.rows > 35); check('K04', 'The long lists run over several pages with the heading and the page numbers on each', big.length >= 1 && big.every(x => x.pages >= 2 && x.footer && x.headRepeats), JSON.stringify(summary));
  // The long name wraps inside its cell (the words break across lines), so read it back as one run with the line breaks removed
  const raw = execFileSync('pdftotext', ['-raw', dir + 'staff-register.pdf', '-'], { encoding: 'utf8' }).replace(/\s+/g, '');
  const parts = ['Venkataramana', 'Subramanyesh', 'Lakshminarasimha', 'ವೆಂಕಟರಮಣ', 'ಸುಬ್ರಹ್ಮಣ್ಯೇಶ್ವರ'];
  const missing = parts.filter(w => !raw.includes(w.replace(/\s+/g, '')));
  await go(eo, '/temple/people-reports?kind=staff-register&format=print'); const clipped = await eo.evaluate(() => [...document.querySelectorAll('td')].filter(t => t.scrollWidth > t.clientWidth + 1).length);
  check('K05', 'The very long name (Kannada and English) wraps inside its cell and is not cut: every part of it is in the PDF, no cell is clipped', !missing.length && clipped === 0, JSON.stringify({ missing, clipped }));
  writeFileSync(dir + 'summary.json', JSON.stringify(summary, null, 1));
} catch (e) { check('ERR', 'journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase2/journey10-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs.slice(0, 40) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);
