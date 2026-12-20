// Local preview of the cash-to-print journey (no Docker, no Mongo): the booking test world on a port, with the cashier's session cookie and a
// helper to give the cashier a fresh face check for the counter, so the browser can press Received and Print tickets. Development only.
// Usage: MYPRAYER_MINISTRY_APPROVALS=cascade PORT=8097 node dev/browser/eticket-print-preview.ts /tmp/eticket-print.json
// Then: curl -s -X POST localhost:8097/__verify   (fresh face check for print:syn-counter-01)
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { bookingWorld } from '../../test/booking-world.ts';

const port = Number(process.env.PORT ?? 8097);
const w = await bookingWorld({ capacity: 40, gate: true });
const out = process.argv[2] ?? '/tmp/eticket-print.json';
w.toWindow(60_000);
writeFileSync(out, JSON.stringify({ port, cashier: w.cashier.a }, null, 1));
const app = (w.h as unknown as { server: import('node:http').Server }).server;
// The world's own server answers everything except the verify helper, which a second small server forwards to.
app.listen(port, () => console.log('Print preview on http://localhost:' + port));
createServer(async (req, res) => {
  const done = await w.h.stepUp(w.cashier.a, 'print:syn-counter-01');
  res.writeHead(done.status).end(done.text);
}).listen(port + 1, () => console.log('Face-check helper on http://localhost:' + (port + 1)));
