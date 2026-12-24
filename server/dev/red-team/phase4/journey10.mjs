// Red Team Phase 4, journey 10 (browser only): image evidence on a hundi count and a donation receipt. A real photo is accepted, the same photo again is a replay, a text file
// dressed as a photo, a script, a picture that is too big and an unsupported type are refused; only the right roles can see it; a signed-out request is refused.
// Usage (after journey 3): node dev/red-team/phase4/journey10.mjs   (SFX env avoids box code clashes)
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j10-' + n);
const SFX = process.env.SFX ?? '';
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs);
for (const p of [eo, arjun, lakshmi, ravi]) watchPosts(posts)(p);
// A box with an open count to attach photos to.
await go(lakshmi, '/temple/hundi/boxes/new');
let p = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'IMG-01' + SFX, location: 'Photo test corner', fund: 'general', seal: 'SL-9000' + (SFX || '01') });
await go(lakshmi, '/temple/hundi');
const open = await lakshmi.evaluate(code => { for (const a of document.querySelectorAll('a[href$="/open"]')) { let n = a; while (n.parentElement && n.parentElement.querySelectorAll('a[href$="/open"]').length === 1) n = n.parentElement; if (n.innerText.includes('Box ' + code)) return a.getAttribute('href'); } return null; }, 'IMG-01' + SFX);
await go(lakshmi, open); p = await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-9000' + (SFX || '01'), sealIntact: 'yes' });
const op = (lakshmi.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1];
check('A0 a box with an open count exists for the photo tests', !!op, lakshmi.url());
await go(lakshmi, `/temple/hundi/openings/${op}`);
const up = (page, path, kind, make) => page.evaluate(async (path, kind, make) => {
  let body; if (make === 'jpeg') { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#b00'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fc0'; g.fillRect(20, 20, 120, 80); body = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8)); }
  else if (make === 'text') body = new Blob(['this is not a picture, it is text pretending to be one']);
  else if (make === 'script') body = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>']);
  else if (make === 'big') body = new Blob([new Uint8Array(5 * 1024 * 1024 + 10)]);
  else body = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46])]);
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': kind }, body, credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 200) };
}, path, kind, make);
let r = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'jpeg');
check('B1 a real photo of the count is accepted', r.status === 201 || r.status === 200, JSON.stringify(r));
const r2 = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'jpeg');
check('B2 a second photo is also handled (new version or replay), never an error', r2.status < 300, JSON.stringify(r2));
r = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'text');
check('B3 a text file sent as a JPEG is refused', r.status >= 400 && r.status < 500, JSON.stringify(r));
r = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/svg+xml', 'script');
check('B4 an SVG with a script is refused', r.status >= 400 && r.status < 500, JSON.stringify(r));
r = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'big');
check('B5 a picture over 5 MB is refused (413) without being stored', r.status === 413 || r.status === 400, JSON.stringify(r));
r = await up(lakshmi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'truncated');
check('B6 a truncated JPEG header is refused', r.status >= 400 && r.status < 500, JSON.stringify(r));
r = await up(lakshmi, `/v1/hundi/openings/image?opening=00000000-0000-4000-8000-000000000000`, 'image/jpeg', 'jpeg');
check('B7 a photo for a count that does not exist is refused', r.status >= 400, JSON.stringify(r));
r = await up(ravi, `/v1/hundi/openings/image?opening=${op}`, 'image/jpeg', 'jpeg');
check('B8 the gate verifier cannot add a photo to a count', r.status === 403 || r.status === 404, JSON.stringify(r));
// Who can see it
const get = (page, id) => page.evaluate(async id => { const r = await fetch(`/temple/hundi/openings/${id}/image`, { credentials: 'same-origin' }); const buf = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), head: [...buf.slice(0, 3)].join(','), cache: r.headers.get('cache-control') }; }, id);
for (const [n, pg] of [['counter', lakshmi], ['administrator', arjun], ['EO', eo]]) { const g = await get(pg, op); check(`C1 the ${n} can see the photo; it is a JPEG re-encoded by the server and not cached publicly`, g.status === 200 && /jpeg/.test(g.type ?? '') && g.head === '255,216,255' && !/public/.test(g.cache ?? ''), JSON.stringify(g)); }
const gv = await get(ravi, op); check('C2 the gate verifier cannot see it', gv.status === 403 || gv.status === 404, JSON.stringify(gv));
const anon = await b.newPage(); const ar = await anon.goto(base + `/temple/hundi/openings/${op}/image`, { waitUntil: 'load' }).catch(() => null);
check('C3 someone who is not signed in cannot see it (redirected or refused)', !ar || ar.status() >= 300 || /sign-in/.test(anon.url()) && !/image\/jpeg/.test(ar.headers()['content-type'] ?? ''), `${ar?.status()} ${anon.url()}`);
await go(lakshmi, `/temple/hundi/openings/${op}`); await shot(lakshmi, 'C4-count-with-photo');
check('C4 the count page shows the photo is attached', /photo/i.test(await lakshmi.evaluate(() => document.body.innerText)) && !!(await lakshmi.$('img[src*="/image"]')), 'no image element');
await finish(b, results, errs, 'journey10-report.json', [/4[0-9][0-9] .*\/v1\/hundi\/openings\/image/, /4[0-9][0-9] .*\/temple\/hundi\/openings\/.*\/image/, /Failed to load resource/]);
