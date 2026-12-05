import type { MartRow, MartSink } from './evidence.ts';

// Shared ClickHouse mart sink over the HTTP interface (JSONEachRow). Idempotent by event_id via ReplacingMergeTree, so replays and
// duplicate deliveries collapse. The DDL below is the contract; it has not been run against a live ClickHouse in this build.
export const martDdl = `CREATE TABLE IF NOT EXISTS myprayer_audit_events (
  event_id String, seq UInt64, occurred_at DateTime64(3, 'UTC'), actor String, actor_type LowCardinality(String),
  role Nullable(String), assignment_id Nullable(String), institution Nullable(String), jurisdiction Nullable(String), station Nullable(String),
  action String, outcome LowCardinality(String), reason Nullable(String), record Nullable(String), record_version Nullable(UInt32),
  policy_version String, prev_hash FixedString(64), hash FixedString(64), corrects Nullable(String), approvals String, correlation_id Nullable(String)
) ENGINE = ReplacingMergeTree ORDER BY (event_id)`;

function clickhouseUrl(endpoint: string, insecureDevelopment: boolean) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' && !insecureDevelopment && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('ClickHouse endpoint must use HTTPS');
  return url;
}
const basic = (user: string, password: string) => 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
// Reads the deduplicated mart (FINAL) so reconciliation compares what analysts would see.
export async function readMart(endpoint: string, user: string, password: string, insecureDevelopment = false, fetcher: typeof fetch = fetch): Promise<MartRow[]> {
  const url = clickhouseUrl(endpoint, insecureDevelopment);
  // institution, action and outcome feed the auditor's per-temple totals (lineage.ts martTotals); event_id, seq and hash the delivery check.
  url.searchParams.set('query', 'SELECT event_id, seq, hash, institution, action, outcome FROM myprayer_audit_events FINAL ORDER BY seq FORMAT JSONEachRow');
  const response = await fetcher(url, { headers: { authorization: basic(user, password) }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('mart_read_failed_' + response.status);
  return (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line) as MartRow);
}
export function clickhouseSink(endpoint: string, user: string, password: string, fetcher: typeof fetch = fetch, insecureDevelopment = false): MartSink {
  const url = clickhouseUrl(endpoint, insecureDevelopment);
  url.searchParams.set('query', 'INSERT INTO myprayer_audit_events FORMAT JSONEachRow');
  url.searchParams.set('date_time_input_format', 'best_effort');
  return {
    async write(rows: MartRow[]) {
      const response = await fetcher(url, {
        method: 'POST', headers: { 'content-type': 'application/x-ndjson', authorization: basic(user, password) },
        body: rows.map(row => JSON.stringify(row)).join('\n'), signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('mart_rejected_' + response.status + '_ch' + (response.headers.get('x-clickhouse-exception-code') ?? 'none'));
    },
  };
}
