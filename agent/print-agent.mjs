#!/usr/bin/env node
// MyPrayer reference print agent (Node.js 20+, no dependencies). Leases ESC/POS print jobs from the MyPrayer server for the one printer it
// is enrolled for and writes them to an 80 mm thermal printer over RAW TCP (port 9100: a network ESC/POS printer, or the thermal printer
// simulator). Contract: docs/modules/printer-agent.md. It never decides what may be printed: the server issues each job, with its numbers
// and QRs, for an attempt the server has already authorized.
//
//   node print-agent.mjs enroll --server URL --institution ID --code CODE [--state FILE]
//   node print-agent.mjs run    --server URL --printer HOST:PORT [--state FILE] [--once] [--poll-ms 500] [--status-timeout-ms 1500]
//
// Per job: lease -> device status before sending (DLE EOT 1, 2, 4; a fault or no answer means nothing was sent: failed_before_send) ->
// DISPATCHING accepted by the server (else do not print) -> write-ahead journal -> write the bytes -> device status after the cut
// (DLE EOT 1, 2, 3, 4) -> report. 'printed' = every byte accepted and no paper, cover or cutter fault reported after the cut; anything
// else after DISPATCHING is 'unknown' (never retried automatically). On start, a journal entry left at DISPATCHING is reported 'unknown'.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { printJob, recover, openPrinter, deviceFaults } from './print-agent-core.mjs';
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  pairing: { type: 'string' }, server: { type: 'string' }, institution: { type: 'string' }, code: { type: 'string' }, state: { type: 'string', default: 'myprayer-agent-state.json' },
  printer: { type: 'string' }, once: { type: 'boolean', default: false }, 'poll-ms': { type: 'string', default: '500' }, 'status-timeout-ms': { type: 'string', default: '1500' },
  'connect-timeout-ms': { type: 'string', default: '3000' },
} });
const command = positionals[0];
const journalFile = values.state + '.journal.jsonl';
const log = (event, detail = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));
const fail = message => { console.error(message); process.exit(2); };

async function api(path, body, token) {
  const response = await fetch(new URL(path, values.server), { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(10_000) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'http_' + response.status), { status: response.status });
  return result;
}

function readState() {
  if (!existsSync(values.state)) fail('Not enrolled: run "enroll" first (state file ' + values.state + ').');
  return JSON.parse(readFileSync(values.state, 'utf8'));
}

// The operator supplies the trusted server and target. A downloaded file cannot redirect the agent.
if (command === 'pair') {
  if (!values.pairing || !values.server) fail('pair needs --server URL --pairing FILE [--printer HOST:PORT]');
  if (existsSync(values.state)) fail('Agent state exists. Use a fresh --state path for replacement.');
  const pair = JSON.parse(readFileSync(values.pairing, 'utf8'));
  const server = new URL(values.server);
  if (server.origin !== pair.server || (server.protocol !== 'https:' && !['127.0.0.1','localhost'].includes(server.hostname)))
    fail('Check the portal address before pairing.');
  if (!(Date.parse(pair.expiresAt) > Date.now())) fail('Pairing expired. Request a fresh file from Device Support.');
  values.printer ??= '127.0.0.1:9100';
  const printer = await openPrinter(values.printer, Number(values['connect-timeout-ms']));
  const faults = await deviceFaults(printer, [1,2,3,4], Number(values['status-timeout-ms'])).finally(() => printer.end());
  if (faults.length) fail('Check the printer before pairing: '+faults.join(', '));
  values.institution = pair.institution;
  values.code = pair.code;
  log('printer_detected', { target:values.printer });
}
if (command === 'enroll' || command === 'pair') {
  if (!values.server || !values.institution || !values.code) fail('enroll needs --server, --institution and --code');
  const r = await api('/v1/print-agent/enroll', { institution: values.institution, code: values.code });
  writeFileSync(values.state, JSON.stringify({ server: values.server, institution: r.institution, printer: r.printer, token: r.token, enrolledAt: new Date().toISOString() }, null, 1), { mode: 0o600 });
  chmodSync(values.state, 0o600);
  log('enrolled', { printer: r.printer, institution: r.institution, state: values.state });
}
if (command === 'run' || command === 'pair') {
  const state = readState();
  values.server ??= state.server;
  if (!values.printer) fail('run needs --printer HOST:PORT (RAW TCP, e.g. 127.0.0.1:9100)');
  // Recovery: anything left at DISPATCHING by an earlier run may or may not have printed.
  const agentApi = (path, body) => api(path, body, state.token);
  await recover(agentApi, journalFile, log);
  log('running', { printer: state.printer, target: values.printer });
  for (;;) {
    try {
      const { job } = await api('/v1/print-agent/lease', {}, state.token);
      if (job) { const r = await printJob(agentApi, job, { printer: values.printer, journal: journalFile, statusTimeoutMs: Number(values['status-timeout-ms']),
        connectTimeoutMs: Number(values['connect-timeout-ms']), log }); log('job', { jobId: job.jobId, attempt: job.attempt, ...r }); if (values.once) break; continue; }
    } catch (error) {
      log('poll_failed', { error: error.message });
      if (error.status === 401) fail('This agent is no longer enrolled (replaced or unknown). Enroll it again with a new code.');
    }
    if (values.once) break;
    await new Promise(r => setTimeout(r, Number(values['poll-ms'])));
  }
} else {
  if (command !== 'enroll') fail('usage: print-agent.mjs pair|enroll|run (see the header of this file)');
}
