// Red Team Phase 3: proves the real MongoDB refuses to pass the end of a serial series (no wrap, no repeat, counter unchanged). Run against the Red Team stack.
import { MongoClient, Long } from 'mongodb';
const c = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const col = c.db('myprayer_local_redteam').collection('zz_overflow_probe');
await col.deleteMany({}); await col.insertOne({ _id: 'a', last: Long.MAX_VALUE.subtract(Long.fromNumber(2)) });
try { const r = await col.findOneAndUpdate({ _id: 'a' }, { $inc: { last: Long.fromNumber(5) } }, { returnDocument: 'after', promoteLongs: false }); console.log('result', r.last, r.last?.constructor?.name, r.last?.isNegative?.()); } catch (e) { console.log('ERR', e.message); }
console.log('stored', JSON.stringify((await col.findOne({ _id: 'a' }, { promoteLongs: false }))));
await col.drop(); await c.close();
