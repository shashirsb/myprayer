// Local TLS front for the Red Team stack: https://localhost:8232 -> http://127.0.0.1:8231. Loopback only, self-signed certificate.
import { createServer } from 'node:https';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';
const [keyFile, certFile] = process.argv.slice(2);
createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (req, res) => {
  const up = request({ host: '127.0.0.1', port: 8231, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, r => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end('stack not running'); });
  req.pipe(up);
}).listen(8232, '127.0.0.1', () => console.log('tls proxy on https://localhost:8232'));
