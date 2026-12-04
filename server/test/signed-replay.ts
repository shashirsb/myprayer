// Test helper: offline replay through an enrolled gate device and a signed batch (the only way offline scans are confirmed).
// One device per (temple, label), enrolled on first use with a code from device support; batch numbers increase per device.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { demoLogin } from '../dev/demo.ts';
import { batchMessage } from '../src/gate-devices.ts';

type H = { request(url: string, cookie?: string, body?: object): Promise<{ status: number; text: string; json(): any }>; signIn(login: string, assignment: string): Promise<string> };
export function signedReplay(h: H, gateStation = 'syn-counter-01') {
  const devices = new Map<string, { id: string; key: KeyObject; seq: number; institution: string }>();
  let n = 0;
  return async (temple: 'a' | 'b', gateSession: string, label: string, scans: object[]) => {
    const institution = 'syn-temple-' + temple;
    let d = devices.get(temple + label);
    if (!d) {
      const support = await h.signIn(demoLogin, 'device-support@temple-' + temple);
      const code = (await h.request('/v1/gate-devices/codes', support, { gate: gateStation, name: 'Test device ' + label })).json().code;
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      const jwk = publicKey.export({ format: 'jwk' });
      const enrolled = await h.request('/v1/gate-devices/enroll', gateSession, { code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } });
      assert.equal(enrolled.status, 201, enrolled.text);
      d = { id: enrolled.json().device.id, key: privateKey, seq: 0, institution };
      devices.set(temple + label, d);
    }
    const batch = { institution, gate: gateStation, deviceId: d.id, batchId: 'tbatch-' + String(++n).padStart(6, '0') + '-' + temple, batchSeq: ++d.seq, scans };
    return h.request('/v1/admission/batches', gateSession, { batch, signature: sign('sha256', Buffer.from(batchMessage(batch as never)), { key: d.key, dsaEncoding: 'ieee-p1363' }).toString('base64url') });
  };
}
