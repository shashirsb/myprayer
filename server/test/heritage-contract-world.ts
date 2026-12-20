// The Jewellery & Heritage world shared by the role contract (test/heritage-ui-contract.test.ts) and the local screen preview
// (dev/browser/heritage-preview.ts): a test temple with a record in every state a heritage screen can show, and a signed-in session for every role
// that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start (test/heritage-world.ts), moved on once so that one
// ritual return is overdue.
//   items: awaiting custody (photo and PDF), not valued, valued with a revaluation applied (history), a revaluation waiting for approval, damaged,
//   missing (loss incident), stolen (theft with an insurance claim), repaired (damage incident waiting to be closed)
//   issues: requested, authorised, handed over, with the priest, overdue, priest handing back, returned (with a weight discrepancy), refused, cancelled
//   inspections: countersigned, submitted (waiting for the countersignature), open; discrepancies: open, answered; cover: bound, approved, proposed
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { heritageWorld } from './heritage-world.ts';

export type Names = Map<string, string>;
const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

export async function heritageContractWorld() {
  const x = await heritageWorld();
  const { p, ok, req, h } = x, w = x;
  const names: Names = new Map();
  const n = <T extends { id: string }>(rec: T, label: string): T => { names.set(rec.id, '{' + label + '}'); return rec; };
  const upload = async (who: string, body: Buffer, type: string, name: string) => (await ok(h.raw('/v1/heritage/evidence?' + new URLSearchParams({ name }), who, body, type) as never, 201)).file as { id: string };
  const hand = (issue: string, weight = '412.500') => ok(req('/v1/heritage/issues/handover', p.custodian2.a, { issue, weight, condition: 'good' }));
  const acknowledge = (issue: string) => ok(req('/v1/heritage/issues/acknowledge', p.priest.a, { issue }));
  const item = (label: string, v: { id: string; registerNumber: string }) => { names.set(v.registerNumber, '{register ' + label + '}'); return n(v, 'item ' + label); };

  // ---- Items: one waiting for custody (photo and PDF), one in custody and not valued. ----
  const photo = await upload(p.clerk.a, jpeg(1), 'image/jpeg', 'kiritam.jpg'), deed = await upload(p.clerk.a, pdf, 'application/pdf', 'gift deed.pdf');
  n(photo, 'photo'); n(deed, 'deed');
  const awaiting = item('awaiting custody', (await ok(x.intake({ description: 'Gold necklace given by a devotee', evidenceRef: '', evidenceFiles: `${photo.id},${deed.id}` }), 201)).valuable);
  const unvalued = item('not valued', await x.received({ description: 'Silver prabhavali of the main shrine', material: 'silver', weight: '2300.000' }));

  // ---- The ritual that is overdue: handed over and with the priest, then the clock moves on half a day. ----
  const lateItem = item('overdue', await x.valued({ description: 'Silver ritual lamp (kuthuvilakku)', kind: 'ritual-vessel', material: 'silver', weight: '1850.000' }, '30000'));
  const lateIssue = n((await x.issued(lateItem.id)), 'issue overdue');
  await hand(lateIssue.id, '1850.000'); await acknowledge(lateIssue.id);
  await x.hours(12);
  await h.hospitality.sweep();

  // ---- Valuation history: one value, one revaluation applied, one waiting for an approver. ----
  const kiritam = item('kiritam', await x.valued({ description: 'Gold kiritam of the utsava murti' }, '40000'));
  await ok(req('/v1/heritage/valuation', p.valuer.a, { valuable: kiritam.id, value: '42000', basis: 'Synthetic market review' }));
  const necklace = item('revaluation waiting', await x.valued({ description: 'Gold necklace with rubies (vajra haara)', material: 'gold-gem', weight: '186.250' }, '40000'));
  await ok(req('/v1/heritage/valuation', p.valuer.a, { valuable: necklace.id, value: '60000', basis: 'Synthetic re-assay after cleaning' }));

  // ---- Ritual issues in every step. ----
  const requested = item('issue requested', await x.valued({ description: 'Silver chariot (ratha) for the procession', material: 'silver', weight: '5200.000' }, '35000'));
  const iRequested = n((await ok(x.requestIssue(requested.id), 201)).issue as { id: string }, 'issue requested');
  const authorised = item('issue authorised', await x.valued({ description: 'Gold earrings of the goddess' }, '38000'));
  const iAuthorised = n(await x.issued(authorised.id), 'issue authorised');
  const handed = item('issue handed over', await x.valued({ description: 'Gold anklets of the goddess' }, '36000'));
  const iHanded = n(await x.issued(handed.id), 'issue handed over'); await hand(iHanded.id);
  const out = item('issue with the priest', await x.valued({ description: 'Gold crown (makuta) of the festival image' }, '45000'));
  const iOut = n(await x.issued(out.id), 'issue with the priest'); await hand(iOut.id); await acknowledge(iOut.id);
  const offered = item('issue handed back', await x.valued({ description: 'Silver kavacha of the guardian deity' }, '32000'));
  const iOffered = n(await x.issued(offered.id), 'issue handed back'); await hand(iOffered.id); await acknowledge(iOffered.id);
  await ok(req('/v1/heritage/issues/return', p.priest.a, { issue: iOffered.id, note: 'Returned after the procession' }));
  const back = item('issue returned', await x.valued({ description: 'Gold pendant with a lighter weight on return' }, '33000'));
  const iBack = n(await x.issued(back.id), 'issue returned'); await hand(iBack.id); await acknowledge(iBack.id);
  await ok(req('/v1/heritage/issues/return', p.priest.a, { issue: iBack.id, note: 'Returned after the procession' }));
  const received = await ok(req('/v1/heritage/issues/receive', p.custodian2.a, { issue: iBack.id, weight: '405.000', condition: 'worn', note: 'A stone seems loose and the weight is down' }));
  const dWeight = n(received.discrepancies[0] as { id: string }, 'discrepancy open');
  const refused = item('issue refused', await x.valued({ description: 'Gold bangles for the festival' }, '31000'));
  const iRefused = n((await ok(x.requestIssue(refused.id), 201)).issue as { id: string }, 'issue refused');
  await ok(req('/v1/heritage/issues/authorise', p.admin.a, { issue: iRefused.id, decision: 'reject', reason: 'Synthetic refusal: the ritual was called off' }));
  const cancelled = item('issue cancelled', await x.valued({ description: 'Silver plates for the offering' }, '28000'));
  const iCancelled = n((await ok(x.requestIssue(cancelled.id), 201)).issue as { id: string }, 'issue cancelled');
  await ok(req('/v1/heritage/issues/cancel', p.officer.a, { issue: iCancelled.id, reason: 'Synthetic: the priest was not available' }));

  // ---- A damaged ornament, repaired and waiting to be closed. ----
  const dented = item('repaired', await x.valued({ description: 'Gold hip belt (odyanam)', weight: '300.000' }, '37000'));
  const iDamage = n((await ok(req('/v1/heritage/incidents', p.custodian2.a, { requestKey: w.next('jld'), valuable: dented.id, kind: 'damage', discoveredAt: x.local(-1), description: 'Synthetic dent found on the belt while cleaning' }), 201)).incident as { id: string }, 'incident repaired');
  await ok(req('/v1/heritage/incidents/repair', p.custodian2.a, { incident: iDamage.id, condition: 'good', workReference: 'WO-SYN-1', note: 'Dent removed by the temple goldsmith' }));
  const damaged = item('damaged', await x.valued({ description: 'Silver temple bell with a crack', material: 'silver', weight: '900.000' }, '12000'));
  const iCrack = n((await ok(req('/v1/heritage/incidents', p.custodian2.a, { requestKey: w.next('jld'), valuable: damaged.id, kind: 'damage', discoveredAt: x.local(-1), description: 'Synthetic crack found in the bell' }), 201)).incident as { id: string }, 'incident reported');

  // ---- The roles a live temple runs on: the module administrator and the EO with final decisions (like the laptop temple). ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const administrator = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'heritage-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();

  // ---- Inspections: one countersigned, one submitted and waiting, one open. A missing item raises a discrepancy and a loss report. ----
  const missing = item('missing', await x.valued({ description: 'Gold ring of the deity (mudra)', weight: '12.400' }, '22000'));
  const walk = async (inspection: { id: string }, only = 99, missingId?: string, who = p.valuer.a) => {
    const lines = (await ok(req('/v1/heritage/detail?kind=inspection&id=' + inspection.id, who))).doc.lines as { valuableId: string; expected: { status: string; weightMilligrams?: number; condition?: string; location?: string } }[];
    for (const l of lines.slice(0, only)) await ok(req('/v1/heritage/inspections/line', who, l.valuableId === missingId
      ? { inspection: inspection.id, valuable: l.valuableId, outcome: 'missing', note: 'Not in the cabinet where the register places it' }
      : { inspection: inspection.id, valuable: l.valuableId, outcome: l.expected.status === 'issued' ? 'out_on_issue' : 'present', condition: l.expected.condition ?? 'good', location: l.expected.location ?? 'Synthetic strongroom',
        ...(l.expected.weightMilligrams !== undefined ? { weight: (l.expected.weightMilligrams / 1000).toFixed(3) } : {}) }));
  };
  const start = async (who = p.valuer.a) => n((await ok(req('/v1/heritage/inspections', who, { requestKey: w.next('jin'), scope: 'all' }), 201)).inspection as { id: string }, 'inspection');
  const signed = await start(); names.set(signed.id, '{inspection countersigned}');
  await walk(signed, 99, missing.id);
  await ok(req('/v1/heritage/inspections/submit', p.valuer.a, { inspection: signed.id }));
  await ok(req('/v1/heritage/inspections/countersign', p.admin.a, { inspection: signed.id, decision: 'countersign', note: 'Synthetic countersignature' }));
  const returned = await start(); names.set(returned.id, '{inspection returned}');
  await walk(returned);
  await ok(req('/v1/heritage/inspections/submit', p.valuer.a, { inspection: returned.id }));
  await ok(req('/v1/heritage/inspections/countersign', p.admin.a, { inspection: returned.id, decision: 'return', note: 'Synthetic: check the weights again' }));
  const submitted = await start(); names.set(submitted.id, '{inspection submitted}');
  await walk(submitted);
  await ok(req('/v1/heritage/inspections/submit', p.valuer.a, { inspection: submitted.id }));
  const missingReport = (await x.ok(req('/v1/heritage', p.valuer.a))).discrepancies.find((d: { valuableId: string }) => d.valuableId === missing.id) as { id: string };
  n(missingReport, 'discrepancy answered');
  const iLoss = n((await ok(req('/v1/heritage/incidents', p.custodian2.a, { requestKey: w.next('jld'), valuable: missing.id, kind: 'loss', discoveredAt: x.local(-1), description: 'Cannot be found after a full search of the strongroom' }), 201)).incident as { id: string }, 'incident loss');
  await ok(req('/v1/heritage/discrepancies/respond', p.custodian2.a, { discrepancy: missingReport.id, action: 'incident', incident: iLoss.id, explanation: 'Item cannot be found; incident reported' }));

  // ---- Insurance: bound, approved and waiting to be bound, proposed and waiting for approval; a theft with a claim. ----
  const cover = (items: string[], fields: Record<string, unknown> = {}) => req('/v1/heritage/coverages', p.accountant.a, { requestKey: w.next('jcv'), insurer: 'SYN-INSURER-1', items: items.join(','), sumInsured: '45000', premium: '900', startDay: w.day(-10), endDay: w.day(300), ...fields });
  const cBound = n((await ok(cover([kiritam.id]), 201)).coverage as { id: string }, 'cover bound');
  await ok(req('/v1/heritage/coverages/decide', p.finance.a, { coverage: cBound.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  await ok(req('/v1/heritage/coverages/bind', p.accountant.a, { coverage: cBound.id }));
  const cApproved = n((await ok(cover([out.id], { sumInsured: '50000' }), 201)).coverage as { id: string }, 'cover approved');
  await ok(req('/v1/heritage/coverages/decide', p.finance.a, { coverage: cApproved.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  const cProposed = n((await ok(cover([handed.id], { sumInsured: '40000', premium: '800' }), 201)).coverage as { id: string }, 'cover proposed');
  const iTheft = n((await ok(req('/v1/heritage/incidents', p.custodian2.a, { requestKey: w.next('jld'), valuable: kiritam.id, kind: 'theft', policeReference: 'FIR-SYN-001/2027', discoveredAt: x.local(-2), description: 'Synthetic theft of the kiritam from the display case' }), 201)).incident as { id: string }, 'incident theft');
  await ok(req('/v1/heritage/incidents/claim', p.accountant.a, { incident: iTheft.id, coverage: cBound.id }));

  const sessions: Record<string, string> = {
    administrator, finalOfficer, officer: p.officer.a, appointedAdministrator: p.admin.a, selfAdmin: p.selfAdmin, clerk: p.clerk.a, custodian: p.custodian2.a, valuer: p.valuer.a, finance: p.finance.a,
    accountant: p.accountant.a, priest: p.priest.a, priest2: p.priest2.a, auditor: p.auditor, otherClerk: p.clerk.b, otherOfficer: p.officer.b,
    ministry1: p.ministry1, ministry2: p.ministry2, state: p.state, operator: p.operator, regApprover: p.regApprover, ruleDecider: p.ruleDecider,
  };
  const records = { awaiting, unvalued, lateItem, kiritam, necklace, requested, authorised, handed, out, offered, back, refused, cancelled, dented, damaged, missing,
    lateIssue, iRequested, iAuthorised, iHanded, iOut, iOffered, iBack, iRefused, iCancelled, signed, returned, submitted, dWeight, dMissing: missingReport, cBound, cApproved, cProposed, iDamage, iCrack, iLoss, iTheft, photo, deed };
  return { x, h, w, names, sessions, records, temple: w.temple('a'), code: w.code('a') };
}
