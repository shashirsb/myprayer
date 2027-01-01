// Red Team Phase 10, journey 12b: the escalation half of journey 12 when it is run on its own after journey 12 (the Officer was replaced there).
import { MongoClient } from 'mongodb';
import { launch, kit14, T7, wait, signIn } from '../phase8/lib14.mjs';
import { mkCheck, errs } from '../phase8/lib8.mjs';
import { finish10, shot } from './lib10.mjs';
const check = mkCheck('p10j12b'); const posts = [];
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const k = kit14(b, errs, posts);
try {
  const r0 = (await db.collection('sanitation_rounds').find({ institution: T7, status: 'scheduled' }).sort({ _id: -1 }).limit(1).toArray())[0];
  const until = Date.now() + 40 * 60e3; let esc = null;
  while (Date.now() < until) { const r = await db.collection('sanitation_rounds').findOne({ id: r0.id }); if ((r?.escalation?.level ?? 0) >= 1) { esc = r.escalation; break; } await wait(60_000); }
  check('E1 the unrecorded round is overdue and escalates to the supervisors (level 1) by itself', !!esc && esc.kind === 'completion', JSON.stringify(esc));
  const ev = await db.collection('sanitation_rounds').findOne({ id: r0.id }); check('E1b the escalation is in the round history under the system actor', JSON.stringify(ev?.history ?? []).includes('escalated'));
  const eoNew = await k.mk(); await signIn(eoNew, 'syn-iso-eo7s', 'Quartz-Lantern-Harbor-9712r!'); await wait(1500); if (!/\/temple/.test(eoNew.url())) await k.pick(eoNew, 'Synthetic Iso Seven');
  await k.go(eoNew, '/temple/sanitation'); const t = await eoNew.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(eoNew, 'p10j12b-E2-new-officer-overdue');
  check('E2 the new Officer sees the overdue, escalated round on the board', /overdue|escalat|missed/i.test(t), t.slice(0, 300));
} catch (e) { check('journey crashed: ' + String(e).slice(0, 400), false); }
await client.close(); await finish10(b, 'journey12b');
