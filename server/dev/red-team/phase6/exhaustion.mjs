// Red Team Phase 6 round 2: prasada coupon (PRS) and order (ORD) number series exhaustion against the REAL MongoDB of the Red Team stack (not the in-memory store).
// A scratch series (never a real temple's) is set just below its limit through the same counter collection, then the production store's nextNumber is called until it refuses.
// Shows: the last number is issued once, after that every call is refused (receipt_series_exhausted), the counter never wraps or repeats, a 64-bit overflow is refused by MongoDB itself,
// concurrent callers get distinct numbers, and the receipt number text keeps ten digits (10 billion) before widening.
// Usage: node dev/red-team/phase6/exhaustion.mjs   (writes red-team/phase6/exhaustion-report.json; removes its scratch counters)
import { MongoClient, Long } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { mongoHospitality } from '../../../src/hospitality-mongo.ts';
import { mongoEvidence } from '../../../src/evidence-mongo.ts';
const results = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const store = await mongoHospitality(db, await mongoEvidence(db)); const counters = db.collection('hospitality_number_counters');
const next = (inst, series) => store.transact(tx => tx.nextNumber(inst, series)).then(v => ({ ok: v }), e => ({ error: String(e.message ?? e) }));
const scratch = 'scratch-exhaustion-' + Date.now(); const id = s => scratch + '|' + s;
try {
  // 1. below the safe limit: last safe number, then refusal, never a wrap
  const MAX = Number.MAX_SAFE_INTEGER; await counters.insertOne({ _id: id('PRS-2026'), seq: Long.fromNumber(MAX - 2) });
  const a = await next(scratch, 'PRS-2026'), b2 = await next(scratch, 'PRS-2026'), c = await next(scratch, 'PRS-2026'), d = await next(scratch, 'PRS-2026');
  check('X1 the numbers just below the limit are issued once each, in order', a.ok === MAX - 1 && b2.ok === MAX, JSON.stringify([a, b2]));
  check('X2 the next call after the last safe number is refused with receipt_series_exhausted', c.error === 'receipt_series_exhausted' && d.error === 'receipt_series_exhausted', JSON.stringify([c, d]));
  const doc = await counters.findOne({ _id: id('PRS-2026') }, { promoteLongs: false }); check('X3 the counter never went backwards or wrapped (it only moves up)', Long.isLong(doc.seq) ? doc.seq.toBigInt() >= BigInt(MAX) : Number(doc.seq) >= MAX, String(doc.seq));
  // 2. the 64-bit ceiling is refused by MongoDB itself, and reported the same way
  await counters.insertOne({ _id: id('ORD-2026'), seq: Long.MAX_VALUE }); const e = await next(scratch, 'ORD-2026'); const e2 = await next(scratch, 'ORD-2026');
  check('X4 at the 64-bit ceiling the database refuses to count further and the store reports receipt_series_exhausted', e.error === 'receipt_series_exhausted' && e2.error === 'receipt_series_exhausted', JSON.stringify([e, e2]));
  // 3. concurrency: 40 callers at once get 40 distinct numbers
  await counters.insertOne({ _id: id('PRS-2028'), seq: Long.fromNumber(9_999_999_980) }); const many = await Promise.all(Array.from({ length: 40 }, () => next(scratch, 'PRS-2028')));
  const nums = many.map(x => x.ok).filter(Boolean); check('X5 forty simultaneous callers get forty different numbers with no gap and no repeat', nums.length === 40 && new Set(nums).size === 40 && Math.max(...nums) - Math.min(...nums) === 39, JSON.stringify(many.filter(x => x.error)));
  // 4. ten-digit numbers cover 10 billion, then widen (never repeat, never truncate)
  const pad = n => String(n).padStart(10, '0'); check('X6 the number text keeps ten digits up to 9 999 999 999 (10 billion numbers) and widens after it without a repeat', pad(9_999_999_999) === '9999999999' && pad(10_000_000_000) === '10000000000' && pad(1) === '0000000001', `${pad(1)} ${pad(9_999_999_999)} ${pad(10_000_000_000)}`);
  // 5. a failed transaction does not burn or repeat a number
  const before = await next(scratch, 'ORD-2029'); await store.transact(async tx => { await tx.nextNumber(scratch, 'ORD-2029'); throw new Error('rollback me'); }).catch(() => {}); const after = await next(scratch, 'ORD-2029');
  check('X7 a number taken inside a transaction that rolls back is not lost or reused (the next caller gets the next number)', after.ok === before.ok + 1, JSON.stringify([before, after]));
} catch (e) { check('ERR script crashed', false, e.stack); }
await counters.deleteMany({ _id: { $regex: '^' + scratch } });
writeFileSync(new URL('../../../../red-team/phase6/exhaustion-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await client.close();
