import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createServer as http } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('pair probes before enrollment, pins the portal and starts polling', async t => {
  const dir = mkdtempSync(join(tmpdir(),'counter-pair-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  async function listen(server) {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    return '127.0.0.1:'+server.address().port;
  }
  let paperOut = true;
  const printer = await listen(createServer(socket => socket.on('data', bytes => {
    assert.deepEqual([...bytes.subarray(0,2)], [16,4]);
    socket.write(Buffer.from([bytes[2]===4 && paperOut ? 0x72 : 0x12]));
  })));
  const calls = [];
  const server = 'http://'+await listen(http((req,res) => {
    calls.push(req.url);
    res.end(JSON.stringify(req.url.endsWith('/enroll') ? {institution:'test',token:'synthetic',printer:'test'} : {job:null}));
  }));
  const file = {server,institution:'test',code:'synthetic',expiresAt:new Date(Date.now()+600000).toISOString()};
  const pair = () => promisify(execFile)(process.execPath,[fileURLToPath(new URL('./print-agent.mjs',import.meta.url)),
    'pair','--server',server,'--printer',printer,'--pairing','test.json','--once'],{cwd:dir,timeout:15000});
  writeFileSync(join(dir,'test.json'),JSON.stringify({...file,server:'https://other.invalid'}));
  await assert.rejects(pair(),/portal address/);
  writeFileSync(join(dir,'test.json'),JSON.stringify(file));
  await assert.rejects(pair(),/paper_end/);
  assert.deepEqual(calls,[]);
  paperOut = false;
  await pair();
  assert.deepEqual(calls,['/v1/print-agent/enroll','/v1/print-agent/lease']);
  assert.equal(JSON.parse(readFileSync(join(dir,'myprayer-agent-state.json'),'utf8')).printer,'test');
  await assert.rejects(pair(),/state exists/);
});
