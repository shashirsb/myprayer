// In-repo local stand-in for the MyPrayer thermal printer simulator (pre-GCP batch 3): an 80 mm ESC/POS printer on loopback RAW TCP with
// DLE EOT real-time status and a small HTTP control panel, so `test/printer-agent.test.ts` runs without the external simulator folder.
// It implements only what the print agent and the encoder use (src/escpos.ts: ESC @, ESC a, ESC d, LF, GS v 0 raster bands, GS ( k QR
// model 2, GS V 66 n partial cut) and the bench interface of the external simulator (createBench, /state, /control with origin and token).
// It is an engineering stand-in, not a device certification: THERMAL_SIM_DIR still points the test at the external simulator. Synthetic only.
'use strict';
const net = require('node:net');
const http = require('node:http');
const { randomBytes } = require('node:crypto');

const DLE = 0x10, EOT = 0x04, ESC = 0x1b, GS = 0x1d, LF = 0x0a;

// Parses one connection's byte stream. Returns the number of bytes consumed (a command split across chunks waits for more).
function parse(buf, at, on) {
  const b = buf[at];
  const need = n => (buf.length - at >= n ? n : 0);
  if (b === DLE) { if (!need(3)) return 0; if (buf[at + 1] === EOT) on.status(buf[at + 2]); return 3; }
  if (b === LF) { on.feed(1); return 1; }
  if (b === ESC) {
    if (!need(2)) return 0;
    const c = buf[at + 1];
    if (c === 0x40) { on.init(); return 2; }
    if (c === 0x61 || c === 0x64) { if (!need(3)) return 0; if (c === 0x64) on.feed(buf[at + 2]); return 3; }
    return 2;
  }
  if (b === GS) {
    if (!need(2)) return 0;
    const c = buf[at + 1];
    if (c === 0x56) {                       // GS V m [n]
      if (!need(3)) return 0;
      const m = buf[at + 2];
      if (m === 65 || m === 66) { if (!need(4)) return 0; on.cut(m === 66 ? 'partial' : 'full'); return 4; }
      on.cut(m === 1 || m === 49 ? 'partial' : 'full'); return 3;
    }
    if (c === 0x76) {                       // GS v 0 m xL xH yL yH data
      if (!need(8)) return 0;
      const width = buf[at + 4] | (buf[at + 5] << 8), rows = buf[at + 6] | (buf[at + 7] << 8), total = 8 + width * rows;
      if (!need(total)) return 0;
      on.raster(width * 8, rows); return total;
    }
    if (c === 0x28 && buf[at + 2] === 0x6b) { // GS ( k pL pH cn fn [data]
      if (!need(5)) return 0;
      const len = buf[at + 3] | (buf[at + 4] << 8), total = 5 + len;
      if (!need(total)) return 0;
      const cn = buf[at + 5], fn = buf[at + 6];
      if (cn === 0x31 && fn === 0x50) on.qrStore(buf.subarray(at + 8, at + total).toString('latin1'));
      if (cn === 0x31 && fn === 0x51) on.qrPrint();
      return total;
    }
    return 2;
  }
  on.byte(); return 1;
}

function createBench({ dots = 576, printerPort = 9100, webPort = 9180, host = '127.0.0.1' } = {}) {
  const token = randomBytes(16).toString('hex');
  const state = { power: true, paper: true, cover: false, fault: 'none', dots, history: [] };
  const sockets = new Set();
  let printer = null, web = null, boundPrinterPort = printerPort;

  const statusByte = n => {
    let b = 0x12;
    const offline = state.paper === false || state.cover;
    if (n === 1 && offline) b |= 0x08;
    if (n === 2) { if (state.cover) b |= 0x04; if (!state.paper) b |= 0x20; }
    if (n === 4 && !state.paper) b |= 0x60;
    return b;
  };

  function onConnection(socket) {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let buf = Buffer.alloc(0), ticket = { qr: [], printedQr: 0, rasterRows: 0, bytes: 0 }, dataBytes = 0;
    const drop = outcome => { state.history.push({ at: new Date().toISOString(), outcome, qr: ticket.qr.slice(), rasterRows: ticket.rasterRows }); socket.destroy(); };
    const on = {
      status: n => { if (state.fault !== 'status-timeout') socket.write(Buffer.from([statusByte(n)])); },
      init: () => { ticket = { qr: [], printedQr: 0, rasterRows: 0, bytes: 0 }; },
      feed: () => {},
      raster: (width, rows) => { if (width > state.dots) state.history.push({ at: new Date().toISOString(), outcome: 'raster-too-wide', width }); ticket.rasterRows += rows; },
      qrStore: data => { ticket.pending = data; },
      qrPrint: () => { if (ticket.pending !== undefined) { ticket.qr.push(ticket.pending); ticket.pending = undefined; } },
      cut: kind => {
        if (state.fault === 'drop-after-cut') return drop('output-before-disconnect');
        state.history.push({ at: new Date().toISOString(), outcome: 'received', cut: kind, qr: ticket.qr.slice(), rasterRows: ticket.rasterRows, bytes: ticket.bytes });
        ticket = { qr: [], printedQr: 0, rasterRows: 0, bytes: 0 };
      },
      byte: () => {},
    };
    socket.on('data', chunk => {
      if (!state.paper) {
        // Paper out: status queries are still answered; print data is discarded (the agent checks status before sending).
      }
      buf = Buffer.concat([buf, chunk]);
      let at = 0;
      while (at < buf.length && !socket.destroyed) {
        const used = parse(buf, at, on);
        if (!used) break;
        if (buf[at] !== DLE) { ticket.bytes += used; dataBytes += used; }
        at += used;
        if (state.fault === 'drop-mid-job' && dataBytes > 0 && !socket.destroyed) { drop('dropped-mid-job'); break; }
      }
      buf = buf.subarray(at);
    });
  }

  const listen = () => new Promise((resolve, reject) => {
    printer = net.createServer(onConnection);
    printer.once('error', reject);
    printer.listen(boundPrinterPort, host, () => { boundPrinterPort = printer.address().port; resolve(); });
  });
  const unlisten = () => new Promise(resolve => { for (const s of sockets) s.destroy(); if (!printer) return resolve(); printer.close(() => resolve()); printer = null; });

  async function control(action, value) {
    if (action === 'power') { const on = value === true; if (on && !state.power) await listen(); if (!on && state.power) await unlisten(); state.power = on; return; }
    if (action === 'paper') { state.paper = value === true; return; }
    if (action === 'cover') { state.cover = value === true; return; }
    if (action === 'fault') { if (!['none', 'drop-mid-job', 'drop-after-cut', 'status-timeout'].includes(value)) throw new Error('unknown fault'); state.fault = value; return; }
    if (action === 'clear') { state.history = []; return; }
    throw new Error('unknown action');
  }

  async function start() {
    await listen();
    web = http.createServer((req, res) => {
      const panel = 'http://' + host + ':' + web.address().port;
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.method === 'GET' && req.url === '/state') return send(200, { token, power: state.power, paper: state.paper, cover: state.cover, fault: state.fault, dots: state.dots, history: state.history });
      if (req.method === 'POST' && req.url === '/control') {
        if (req.headers.origin !== panel || req.headers['x-control-token'] !== token) return send(403, { error: 'forbidden' });
        let body = '';
        req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
        req.on('end', async () => {
          try { const { action, value } = JSON.parse(body); await control(action, value); send(200, { ok: true }); } catch (e) { send(400, { error: String(e.message) }); }
        });
        return;
      }
      send(404, { error: 'not_found' });
    });
    await new Promise(resolve => web.listen(webPort, host, resolve));
    return { printerPort: boundPrinterPort, webPort: web.address().port };
  }
  async function stop() { await unlisten(); if (web) await new Promise(r => web.close(() => r())); web = null; }
  return { start, stop, close: stop, control, state };
}

module.exports = { createBench };
if (require.main === module) createBench().start().then(p => console.log(`RAW ${p.printerPort}, panel http://127.0.0.1:${p.webPort}/`));
