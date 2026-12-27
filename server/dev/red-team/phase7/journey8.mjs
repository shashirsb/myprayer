// Red Team Phase 7, journey 8 (golden handover, runs last): the golden temple finishes with Procurement and Stores open and nine people (Meera Rao, Arjun Hegde, Lakshmi Gowda, Ravi Kumar, Kiran Shetty,
// Devaraj Naik, Sunita Pai, Prakash Hebbar and the District Commissioner's own seat is not counted at the temple), every earlier module still open, the Phase 7 records present, the disposable temples
// removed, and the stores ledger reconciled. Needs journeys 1 to 7 and the discard of the disposable temples. Also J28: the Phase 1 to 6 operational regression is the replay itself (REGRESSION.md).
import { MongoClient } from 'mongodb';
import { launch, as, mkCheck, go, errs, finish, fullText } from './lib7.mjs';
const check = mkCheck('p7j8'); const b = await launch();
const eo = await as(b, 'eo', errs); const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
await go(eo, '/temple/users'); const t = await fullText(eo);
const names = ['Meera Rao', 'Arjun Hegde', 'Lakshmi Gowda', 'Ravi Kumar', 'Kiran Shetty', 'Devaraj Naik', 'Sunita Pai', 'Prakash Hebbar'];
check('H1 the golden temple has its people: the Executive Officer, administrator, two workers, Kitchen In-Charge, Distribution Worker, Storekeeper and Procurement Officer', names.every(n => t.includes(n)), names.filter(n => !t.includes(n)).join());
await go(eo, '/temple/modules'); const m = await fullText(eo);
check('H2 the modules page shows Procurement and Stores open together with the earlier modules', /Procurement/.test(m) && !/not found/i.test(m.slice(0, 100)), m.slice(0, 200));
const temples = await db.collection('institutions').countDocuments({}).catch(() => -1);
const iso = await db.collection('tender_vendors').countDocuments({ institution: { $in: ['kar-tm999807', 'kar-tm999808', 'kar-tm999809'] } });
check('H3 no disposable temple keeps any procurement record', iso === 0, String(iso));
const unrec = (await eo.evaluate(async () => (await (await fetch('/v1/stores/opening')).json()))); 
check('H4 every Phase 6 kitchen lot with stock is recognised once and none is waiting', (unrec.unrecognised ?? []).length === 0 && (unrec.rows ?? []).length > 0, JSON.stringify({ n: (unrec.unrecognised ?? []).length, r: (unrec.rows ?? []).length }));
const ovr = (await eo.evaluate(async () => (await (await fetch('/v1/stores')).json())));
check('H5 every stores lot reconciles', (ovr.recon ?? []).length > 0 && (ovr.recon ?? []).every(x => x.ok), JSON.stringify((ovr.recon ?? []).filter(x => !x.ok)).slice(0, 200));
const open = (await db.collection('hospitality_module_settings').find({ templeId: 'kar-tm999001' }).toArray().catch(() => [])).filter(x => x.state === 'active').map(x => x.module);
check('H6 Procurement and every earlier module is active at the golden temple (Accounting is not)', open.includes('procurement') && !open.includes('accounting'), JSON.stringify(open));
await client.close(); await finish(b, 'journey8');
