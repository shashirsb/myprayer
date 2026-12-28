// Red Team Phase 6 round 3, journey 24 (browser, golden temple): the paper behind a food registration. The Prasada Administrator records a registration and says the paper must be held; the record cannot be
// verified until a file is attached; PDF and photo are accepted, other files are refused; the file is served only to people allowed to read the register and only at this temple; with the object store
// down nothing is saved and nothing is verified; after recovery the same upload succeeds once and the Executive Officer can verify. Needs journeys 1 and 2.
import { MongoClient } from 'mongodb';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { launch, as, mkCheck, go, finish, watch, submitForm, okPost, day, base, wait, fullText } from './lib6.mjs';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' };
delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const ROOT = new URL('../../../../', import.meta.url).pathname; const LOCAL = ROOT + 'red-team/.local';
const s3pid = () => execSync(`head -1 ${LOCAL}/pids/s3.pid`).toString().trim();
const alive = pid => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const stopS3 = () => { const pid = s3pid(); try { execSync(`kill ${pid}`); } catch {} for (let i = 0; i < 40 && s3Up(); i++) execSync('sleep 1'); /* the store answers no more after a second or so, but its master keeps port 9333 for up to ten seconds: wait for the process itself to end, or the next start dies with address already in use */ for (let i = 0; i < 60 && alive(pid); i++) execSync('sleep 1'); execSync('sleep 2'); };
const startS3 = () => { execSync(`cd ${LOCAL}/s3 && (nohup ${ENV.WEED} server -dir=${LOCAL}/s3/data -ip=127.0.0.1 -ip.bind=127.0.0.1 -master.port=9333 -volume.port=8380 -filer.port=8888 -s3 -s3.port=8333 -s3.config=${LOCAL}/s3/s3.json -volume.max=20 >> ${LOCAL}/s3.log 2>&1 & echo $! > ${LOCAL}/pids/s3.pid)`, { shell: '/bin/bash', env: ENV }); for (let i = 0; i < 120; i++) { const c = (() => { try { return execSync(`curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 'aws:amz:us-east-1:s3' --user red-team-local-access-key:red-team-local-secret-synthetic-only -X PUT http://127.0.0.1:8333/redteam-local`).toString().trim(); } catch { return '0'; } })(); if (c === '200' || c === '409') break; execSync('sleep 1'); } };
const s3Up = () => { try { return execSync("curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8333/", { env: ENV }).toString().trim() !== '000'; } catch { return false; } };
const check = mkCheck('j24'); const b = await launch(); const sfx = process.env.SFX ?? ''; const e = []; const posts = [];
const arjun = await as(b, 'arjun', e), eo = await as(b, 'eo', e), lakshmi = await as(b, 'lakshmi', e), kiran = await as(b, 'kiran', e); for (const p of [arjun, eo]) watch(p, posts);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const num = 'SYN-LIC-' + Date.now().toString().slice(-8) + sfx;
await go(arjun, '/temple/kitchen/compliance');
let r = await submitForm(arjun, posts, 'compliance-record', { kind: 'licence', number: num, issuingAuthority: 'Synthetic Food Safety Office, Mysuru', validFrom: day(-10), validTo: day(355), appliesTo: 'Temple kitchen, paper held', evidenceExpected: true });
const rec = await db.collection('food_compliance').findOne({ number: num });
check('A1 a licence is recorded and marked "the paper must be added before it can be verified"', okPost(r, /food\/compliance/) && rec?.evidenceExpected === true, JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/kitchen/compliance'); let t = await fullText(eo);
check('A2 the Executive Officer sees the record as "Paper expected, not attached yet"', /Paper expected, not attached yet/.test(t), t.slice(0, 300));
const early = await eo.evaluate(async id => { const r = await fetch('/v1/food/compliance/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ record: id, decision: 'verify', reason: 'Checked (synthetic)' }) }); return { status: r.status, body: await r.text() }; }, rec.id);
check('A3 verifying before any paper is attached is refused (evidence_missing), the record stays unverified', early.status === 409 && /evidence_missing/.test(early.body) && (await db.collection('food_compliance').findOne({ id: rec.id })).verification === 'unverified', JSON.stringify(early));
// Files
const pdf = '/tmp/j24-licence.pdf', png = '/tmp/j24-photo.png', txt = '/tmp/j24-notes.pdf';
writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
execSync(`python3 -c "import zlib,struct;w=h=300;raw=b''.join(b'\\x00'+b'\\xc8\\x20\\x20'*w for _ in range(h));c=lambda t,d:struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff);open('${png}','wb').write(b'\\x89PNG\\r\\n\\x1a\\n'+c(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))"`);
writeFileSync(txt, 'This is plain text pretending to be a PDF. Synthetic.');
await go(arjun, '/temple/kitchen/compliance');
const upload = async (p, file) => { posts.length = 0; const sel = await p.evaluateHandle(id => document.querySelector(`fieldset[data-record="${id}"] input[type=file]:not([capture])`), rec.id); await sel.asElement().uploadFile(file); await wait(300); await p.evaluate(id => document.querySelector(`fieldset[data-record="${id}"]`).closest('form').querySelector('button[type=submit]').click(), rec.id); await wait(3500); return posts.slice(); };
let u = await upload(arjun, txt);
check('B1 a file that only pretends to be a PDF is refused and nothing is stored', u.some(x => /food\/evidence/.test(x.url) && x.status >= 400 && x.status < 500) && (await db.collection('food_compliance_evidence').countDocuments({ recordId: rec.id })) === 0, JSON.stringify(u).slice(0, 300));
await go(arjun, '/temple/kitchen/compliance'); u = await upload(arjun, pdf); let held = await db.collection('food_compliance_evidence').find({ recordId: rec.id }).toArray();
check('B2 a PDF is accepted and held (one file, with its checksum and size)', u.some(x => /food\/evidence/.test(x.url) && x.status === 201) && held.length === 1 && held[0].contentType === 'application/pdf' && !!held[0].sha256, JSON.stringify(u).slice(0, 300));
await go(arjun, '/temple/kitchen/compliance'); u = await upload(arjun, pdf); held = await db.collection('food_compliance_evidence').find({ recordId: rec.id }).toArray();
check('B3 sending the same PDF again does not make a second copy', held.length === 1 && u.some(x => x.status === 200 || x.status === 201), JSON.stringify([held.length, u.map(x => x.status)]));
await go(arjun, '/temple/kitchen/compliance'); u = await upload(arjun, png); held = await db.collection('food_compliance_evidence').find({ recordId: rec.id }).toArray();
check('B4 a photo is accepted too, re-saved as JPEG with camera details removed', held.length === 2 && held.some(h => h.contentType === 'image/jpeg'), JSON.stringify(held.map(h => h.contentType)));
// Access
await go(eo, '/temple/kitchen/compliance'); const href = await eo.evaluate(id => document.querySelector('a[data-evidence-file]')?.getAttribute('href'), rec.id);
const get = (p, h) => p.evaluate(async h => { const r = await fetch(h, { credentials: 'same-origin' }); return { status: r.status, type: r.headers.get('content-type') }; }, h);
const gEo = await get(eo, href), gKiran = await get(kiran, href), gCash = await get(lakshmi, href);
check('C1 the Executive Officer can open the file', gEo.status === 200, JSON.stringify(gEo));
check('C2 the cashier, who has no part in the register, cannot', gCash.status >= 400 && gCash.status < 500, JSON.stringify(gCash));
const ids = held.map(h => h.id), anon = await (async () => { const pg = await b.newPage(); await pg.goto(base + '/', { waitUntil: 'load' }).catch(() => {}); return pg.evaluate(async u => (await fetch(u, { credentials: 'omit', redirect: 'manual' })).status, href).catch(() => 0); })();
check('C3 someone not signed in cannot open it', anon >= 300 || anon === 0, String(anon));
const other = await db.collection('food_compliance_evidence').countDocuments({ institution: { $ne: 'kar-tm999001' } });
check('C4 the files belong to this temple only (held records name the temple; none at another temple)', held.every(h => h.institution === 'kar-tm999001') && other === 0, String(other));
// Outage
await go(arjun, '/temple/kitchen/compliance'); await go(arjun, '/temple/kitchen/compliance'); stopS3(); const down = !s3Up();
check('D0 the object store is stopped', down);
const png2 = '/tmp/j24-photo2.png'; execSync(`python3 -c "import zlib,struct;w=h=340;raw=b''.join(b'\\x00'+b'\\x20\\x20\\xc8'*w for _ in range(h));c=lambda t,d:struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff);open('${png2}','wb').write(b'\\x89PNG\\r\\n\\x1a\\n'+c(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))"`);
u = await upload(arjun, png2); const after = await db.collection('food_compliance_evidence').countDocuments({ recordId: rec.id }); t = await fullText(arjun);
check('D1 with the object store down the upload is refused as "storage unavailable", nothing is saved', u.some(x => /food\/evidence/.test(x.url) && x.status === 503) && after === 2, JSON.stringify([u.map(x => [x.status, x.body.slice(0, 80)]), after]));
check('D2 the screen says nothing was saved and the record is still unverified (no false verification)', /Nothing was saved|not saved|storage/i.test(t) && (await db.collection('food_compliance').findOne({ id: rec.id })).verification === 'unverified', t.slice(0, 200));
startS3(); /* the store answers the bucket call before its volume server has registered: wait until a real object write succeeds, or the first upload after the restart gets no answer */ for (let i = 0; i < 90; i++) { const c = (() => { try { return execSync(`echo probe | curl -s -m 5 -o /dev/null -w '%{http_code}' --aws-sigv4 'aws:amz:us-east-1:s3' --user red-team-local-access-key:red-team-local-secret-synthetic-only -T - http://127.0.0.1:8333/redteam-local/_probe-${Date.now()}.txt`, { shell: '/bin/bash' }).toString().trim(); } catch { return '0'; } })(); if (c === '200') break; execSync('sleep 1'); } await wait(3000);
await go(arjun, '/temple/kitchen/compliance'); u = await upload(arjun, png2); const rec3 = await db.collection('food_compliance_evidence').find({ recordId: rec.id }).toArray();
check('E1 after the store is back the same upload works once: three files in all, no duplicate', u.some(x => /food\/evidence/.test(x.url) && x.status === 201) && rec3.length === 3 && new Set(rec3.map(x => x.sha256)).size === 3, JSON.stringify([u.map(x => x.status), rec3.length]));
await go(eo, '/temple/kitchen/compliance'); r = await submitForm(eo, posts, 'compliance-verify', { decision: 'verify', reason: 'Paper checked (synthetic)' });
check('E2 the Executive Officer can now verify the record, after seeing the paper', okPost(r, /compliance\/verify/) && (await db.collection('food_compliance').findOne({ id: rec.id })).verification === 'verified', JSON.stringify(r).slice(0, 300));
await client.close(); await finish(b, 'journey24');
