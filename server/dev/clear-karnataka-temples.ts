// Executed only inside the local laptop staff container (dev/clear-karnataka-temples.command).
// Removes the Karnataka temples' synthetic records and keeps the Ministry's (dev/clear-temples.ts), after writing a
// backup that `--restore <file>` puts back exactly. Never runs against anything but the dedicated local stack.
import { readFile, writeFile } from 'node:fs/promises';
import { BSON, MongoClient } from 'mongodb';
import { mongoDbish } from '../src/fixture.ts';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { clearTemples, restoreTemples } from './clear-temples.ts';
import type { Backup } from './clear-temples.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' || env.MONGODB_URI !== uri ||
    env.MONGODB_DB !== 'myprayer_laptop' || env.PORTAL_ORIGIN !== 'https://localhost:9443' ||
    env.MYPRAYER_DEV_SHARED_LOGIN !== 'enabled' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST)
  throw Error('Requires the dedicated local MyPrayer development stack');
const restore = process.argv[2] === '--restore' ? process.argv[3] : null;
if (process.argv[2] && !restore) throw Error('Usage: clear-karnataka-temples.ts [--restore <backup.ejson>]');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = mongoDbish(client.db('myprayer_laptop'));
  if (restore) {
    const backup = BSON.EJSON.parse(await readFile(restore, 'utf8'), { relaxed: false }) as Backup;
    const counts = await restoreTemples(db, backup);
    console.log('Restored ' + JSON.stringify(counts) + ' from the backup taken at ' + backup.at + '.');
  } else {
    const config = s3ConfigFromEnv(env, true);
    const objects = config ? s3ObjectStore(config) : undefined;
    const { backup, report } = await clearTemples(db, { objects });
    const file = '/tmp/myprayer-temple-backup-' + backup.at.replace(/[:.]/g, '-') + '.ejson';
    await writeFile(file, BSON.EJSON.stringify(backup, { relaxed: false }), { mode: 0o600 });
    console.log(JSON.stringify(report, null, 1));
    console.log('BACKUP=' + file);
    console.log('ENROLLMENTS=' + report.enrollments.join(' '));
    if (env.CLICKHOUSE_URL) console.log('NOTE: CLICKHOUSE_URL is set; rows already forwarded to the reporting mart were not removed.');
  }
} finally { await client.close(); }
