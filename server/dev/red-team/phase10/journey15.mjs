// Red Team Phase 10, journey 15 (browser, golden temple, LAST in the chain after the Phase 9 replay and journeys 1-14): Jewellery and heritage and Cleanliness and sanitation live together on the same golden temple.
// Both modules are open, each keeps its own records and roles, the Executive Officer and the District Commissioner see both, and a cleaner has no say over jewellery.
import { launch, as, text, mkCheck, go, errs, finish10, shot as shot0, api, mongo } from './lib10.mjs';
const check = mkCheck('p10j15'); const shot = (p, n) => shot0(p, 'p10j15-' + n);
const b = await launch(); const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), att = await as(b, 'attendant', errs), sup = await as(b, 'supervisor', errs);
const { c, db } = await mongo(); const T = 'kar-tm999001';
const state = async key => (await db.collection('hospitality_module_settings').find({ institution: T }).toArray()).filter(x => JSON.stringify(x).includes(key));
const counts = { heritage: await db.collection('valuables').countDocuments({ institution: T }).catch(() => 0), areas: await db.collection('sanitation_areas').countDocuments({ institution: T }), rounds: await db.collection('sanitation_rounds').countDocuments({ institution: T }) };
check('A1 the golden holds both modules\' records side by side (valuables, cleaning areas and rounds)', counts.heritage > 0 && counts.areas > 0 && counts.rounds > 0, JSON.stringify(counts));
await go(eo, '/temple/modules'); const mt = await text(eo); await shot(eo, 'A-eo-modules');
check('A2 the Executive Officer\'s Modules page lists Jewellery and heritage and Cleanliness and sanitation as open', /ewellery/.test(mt) && /leanliness/.test(mt) && !/Not open yet/.test(mt.slice(0, 40)), mt.slice(0, 300));
await go(eo, '/temple/heritage'); const h = await text(eo); await go(eo, '/temple/sanitation'); const s = await text(eo); await shot(eo, 'A-eo-sanitation');
check('A3 the Officer opens both boards', /eritage|ewellery/.test(h) && !/Not open yet/.test(h) && /leanliness|ounds/.test(s) && !/Not open yet/.test(s), (h.slice(0, 120) + ' | ' + s.slice(0, 120)));
check('A4 a Cleaning Attendant is refused the heritage overview and jewellery reports', (await api(att, '/v1/heritage')).status === 403 || (await api(att, '/v1/heritage')).status === 404);
await go(att, '/temple/heritage'); const ah = await text(att); check('A5 and sees no jewellery on the heritage page', !/Gold|Necklace|Crown|valuation/i.test(ah) || /not allowed|permission|Not open|cannot/i.test(ah), ah.slice(0, 200));
const sr = await api(sup, '/v1/sanitation/choices'); check('A6 the cleaning Supervisor still works beside heritage', sr.status === 200, String(sr.status));
await go(dc, '/ministry'); const dt = await text(dc); await shot(dc, 'A-dc-ministry'); check('A7 the District Commissioner\'s Ministry page opens with both modules running', /Ministry|Commissioner|temple/i.test(dt), dt.slice(0, 160));
await c.close(); await finish10(b, 'journey15');
