// Initiates the single-member replica set rs0 on the Red Team MongoDB (27117), once. The product writes in transactions, which MongoDB
// allows only on a replica set member. Idempotent: an existing set is left untouched. Run from server/ (node dev/red-team/rs-init.mjs).
import { MongoClient } from 'mongodb';
const client = new MongoClient('mongodb://127.0.0.1:27117/?directConnection=true', { serverSelectionTimeoutMS: 15000 });
try {
  await client.connect();
  const admin = client.db('admin');
  let status = null;
  try { status = await admin.command({ replSetGetStatus: 1 }); } catch (e) { if (e.codeName !== 'NotYetInitialized') throw e; }
  if (!status) await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27117' }] } });
  for (let i = 0; i < 60; i++) { const h = await admin.command({ hello: 1 }); if (h.isWritablePrimary) break; await new Promise(r => setTimeout(r, 500)); }
  console.log(status ? 'replica set rs0 already initiated' : 'replica set rs0 initiated');
} finally { await client.close(); }
