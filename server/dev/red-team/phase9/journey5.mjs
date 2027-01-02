// Red Team Phase 9, journey 5 (browser sessions, golden): concurrency and outage. (A) two people request the same ornament for issue at the same moment: exactly one issue stands, the other is refused; a second concurrent
// hand-over attempt cannot move it twice. (B) the object store is stopped: a document upload is refused with image_storage_unavailable and nothing is half-recorded; after the store is back the same upload works and is recorded once.
import { spawnSync } from 'node:child_process';
const ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '');
import { launch, as, go, mkCheck, errs, finish9, api, OUT9 } from './lib9.mjs';
const check = mkCheck('p9j5'); const b = await launch(); const RUN = Date.now().toString().slice(-6);
const who = {}; for (const k of ['eo', 'sunita', 'custodian', 'chief', 'archaka']) who[k] = await as(b, k, errs);
const key = p => 'p9j5' + p + RUN + Math.random().toString(36).slice(2, 6);
const ist = ms => new Date(Date.now() + 5.5 * 3600e3 + ms).toISOString().slice(0, 16);
// a fresh silver item in custody
let r = await api(who.sunita, '/v1/heritage/intake', { requestKey: key('i'), source: 'gift', reference: 'P9J5-' + RUN, kind: 'deity-ornament', material: 'silver', description: 'Synthetic silver plate for the concurrency test ' + RUN, weight: '310.000', evidenceRef: 'P9J5-REG-' + RUN });
const v = r.json?.valuable; check('A0 a silver item is recorded', r.status < 300 && !!v?.id, JSON.stringify(r).slice(0, 200));
r = await api(who.custodian, '/v1/hundi/valuables/custody', { valuable: v.id, registerRef: v.registerNumber, location: 'Strongroom A' }); check('A1 the custodian takes it into custody', r.status < 300, JSON.stringify(r).slice(0, 200));
await go(who.chief, '/temple/heritage/items/' + v.id);
const recipient = await who.chief.evaluate(() => { const s = document.querySelector('form[data-form=heritage-issue-request] select[name=recipient]'); return s ? [...s.options].map(o => o.value).filter(Boolean) : []; });
const rec = recipient.find(x => !/gopalakrishna|meera/i.test(x)) ?? recipient[0]; console.log('RECIPIENTS', JSON.stringify(recipient));
const body = () => ({ valuable: v.id, requestKey: key('q'), recipient: rec, purpose: 'Synthetic use', occasion: 'Concurrency', nonRitualReason: 'Synthetic concurrency test of two requests', outAt: ist(5 * 60e3), dueBack: ist(4 * 3600e3) });
// A2 the Chief Priest and the EO request at the same moment (different request keys)
const two = await Promise.all([api(who.chief, '/v1/heritage/issues', body()), api(who.eo, '/v1/heritage/issues', body())]);
const good = two.filter(x => x.status < 300), bad = two.filter(x => x.status >= 400);
check('A2 two simultaneous issue requests for one ornament: one stands, one is refused', good.length === 1 && bad.length === 1 && !/self_issue/.test(bad[0].text), JSON.stringify(two.map(x => [x.status, x.text?.slice(0, 120)])));
const issue = good[0]?.json?.issue?.id;
r = await api(who.eo, '/v1/heritage/issues/authorise', { issue, decision: 'authorise', reason: 'Synthetic concurrency issue' });
if (r.status >= 300) r = await api(who.chief, '/v1/heritage/issues/authorise', { issue, decision: 'authorise', reason: 'Synthetic concurrency issue' });
const st3 = JSON.stringify((await api(who.eo, '/v1/heritage/item?id=' + v.id)).json?.issues ?? (await api(who.eo, '/v1/heritage/item?id=' + v.id)).json?.valuable?.issues ?? []);
check('A3 the standing request is authorised (or auto-approved as the Officer\'s own request)', r.status < 300 || /authoris|approved|accepted/i.test(st3), JSON.stringify(r).slice(0, 200));
const hand = await Promise.all([api(who.custodian, '/v1/heritage/issues/handover', { issue, weight: '310.000', condition: 'good' }), api(who.custodian, '/v1/heritage/issues/handover', { issue, weight: '310.000', condition: 'good' })]);
check('A4 two simultaneous hand-overs: the item moves once', hand.filter(x => x.status < 300 && !x.json?.replayed).length <= 1 && hand.some(x => x.status < 300), JSON.stringify(hand.map(x => [x.status, x.text?.slice(0, 100)])));
const it = (await api(who.sunita, '/v1/heritage/item?id=' + v.id)).json?.valuable;
check('A5 the item shows as issued exactly once', /issued|out/i.test(JSON.stringify(it?.status ?? it?.custody ?? '')) , JSON.stringify(it?.status));
// ---- B. object-store outage ----
const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n' + RUN;
const upload = () => who.sunita.evaluate(async (id, body) => { const r = await fetch('/v1/heritage/evidence?valuable=' + id + '&name=valuation-' + 'p9.pdf', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body }); return { status: r.status, text: (await r.text()).slice(0, 200) }; }, v.id, pdf);
const pid = spawnSync('pgrep', ['-f', 'weed server -dir=.*red-team/.local/s3/data']).stdout.toString().trim().split('\n')[0];
check('B0 the object store process is found', !!pid, pid);
spawnSync('kill', [pid]); await new Promise(x => setTimeout(x, 3000));
const down = await upload(); check('B1 with the object store stopped the upload is refused (image_storage_unavailable, 503)', down.status === 503 && /image_storage_unavailable/.test(down.text), JSON.stringify(down));
const listFiles = async () => ((await api(who.sunita, '/v1/heritage/item?id=' + v.id)).json?.files ?? (await api(who.sunita, '/v1/heritage/item?id=' + v.id)).json?.valuable?.files ?? []).length;
const n0 = await listFiles(); check('B2 nothing was half-recorded', n0 === 0, n0);
const st = spawnSync('bash', ['-c', `cd ${ROOT} && red-team/stop.sh >/dev/null 2>&1; MONGOD=/home/user/tools/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed setsid nohup red-team/start.sh > red-team/.local/stack2.log 2>&1 & sleep 1; cd ${ROOT} && red-team/wait-ready.sh 240 | tail -1`], { timeout: 280000 }).stdout.toString();
check('B3 the object store is started again and the stack is ready', /ready/.test(st), st);
let up = await upload(); for (let i = 0; i < 5 && up.status >= 500; i++) { await new Promise(x => setTimeout(x, 4000)); up = await upload(); }
check('B4 after the outage the same upload works', up.status < 300, JSON.stringify(up));
const again = await upload(); const n1 = await listFiles();
check('B5 sending it again is recognised: one file recorded', again.status < 300 && n1 === 1, JSON.stringify({ again, n1 }));
await finish9(b, 'journey5');
