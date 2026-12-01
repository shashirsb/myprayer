// Project-end cutover procedure. Nothing here runs automatically and nothing here enables full authentication or enrols anyone.
//   node src/cutover.ts plan    [--env-file F]
//   node src/cutover.ts verify  [--env-file F]
//   node src/cutover.ts execute --in-place --approval "I approve synthetic cutover of <db>" [--env-file F] [--credentials-file F]
// Preferred route is a clean production data store; `execute` is for disposable fixture stores and refuses any store with non-synthetic accounts.
import { readFile, rm } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { mongoEvidence } from './evidence-mongo.ts';
import { execute, mongoDbish, plan, verify } from './fixture.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const command = process.argv[2];
const uri = process.env.MONGODB_URI, database = process.env.MONGODB_DB;
if (!uri || !database || !['plan', 'verify', 'execute'].includes(command ?? '')) { console.error('usage: cutover.ts plan|verify|execute (MONGODB_URI and MONGODB_DB required)'); process.exit(2); }
const envFile = arg('--env-file');
const envText = envFile ? await readFile(envFile, 'utf8').catch(() => { console.error('env file unreadable'); process.exit(2); }) : undefined;
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, writeConcern: { w: 'majority' } });
try {
  await client.connect();
  const db = client.db(database);
  const dbish = mongoDbish(db as never);
  if (command === 'plan') console.log(JSON.stringify(await plan(dbish, database)));
  else if (command === 'verify') { const r = await verify(dbish, envText); console.log(JSON.stringify(r)); process.exitCode = r.clean ? 0 : 1; }
  else {
    const credentialsFile = arg('--credentials-file');
    const evidence = await mongoEvidence(db);
    const result = await execute(dbish, {
      database, approval: arg('--approval') ?? '', inPlace: process.argv.includes('--in-place'), envText,
      removeFiles: credentialsFile ? [() => rm(credentialsFile, { force: true })] : [],
      anchor: input => evidence.append(input),
    });
    console.log(JSON.stringify(result));
    process.exitCode = result.clean ? 0 : 1;
  }
} catch (error) {
  // Refusals carry a fixed reason code and no data.
  console.error('cutover_refused: ' + (error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'unexpected_error'));
  process.exitCode = 1;
} finally { await client.close(); }
