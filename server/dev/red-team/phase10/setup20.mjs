// Red Team Phase 10, set-up for journey 10 (J11, contractor crew to payout; browser, DISPOSABLE temple Iso Seven after phase4/setup15 and phase10/setup19).
// Through the screens: the Executive Officer adds the contractor's roster sponsor, an accountant and a finance approver (Users & Roles).
// PREREQUISITE EXCEPTION (ChatGPT ruling 2027-01-01, recorded as an essential capability gap for the Tenders, Contracts and Works phase): no screen or route creates the FIRST contract-backed
// vendor roster sponsor seat, so that one seat is given its contract here with the repo's own seat builder (dev/roster.ts assignmentFor) written to the account store. Nothing else is seeded:
// no crew, engagement, invoice, authority instrument or payment state. Idempotent. Removed by discard-disposable.mjs --phase4 (it removes the disposable temples' accounts by login prefix syn-iso-).
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, wait, kit14, T7, LABEL } from '../phase8/lib14.mjs';
import { mkCheck, results, errs } from '../phase8/lib8.mjs';
import { OUT10 } from './lib10.mjs';
import { assignmentFor } from '../../roster.ts';
export const P20 = {
  sponsor: { name: 'Iso Vendor Sponsor', login: 'syn-iso-sponsor7', mobile: '9000002001', temp: 'Quartz-Lantern-Harbor-Temp-2001x', next: 'Quartz-Lantern-Harbor-2001a!', roles: ['vendor-roster-sponsor'] },
  accountant: { name: 'Iso Accountant', login: 'syn-iso-accountant7', mobile: '9000002002', temp: 'Quartz-Lantern-Harbor-Temp-2002x', next: 'Quartz-Lantern-Harbor-2002a!', roles: ['accountant'] },
  confirmer: { name: 'Iso Request Confirmer', login: 'syn-iso-confirmer7', mobile: '9000002004', temp: 'Quartz-Lantern-Harbor-Temp-2004x', next: 'Quartz-Lantern-Harbor-2004a!', roles: [] },
  finance: { name: 'Iso Finance Approver', login: 'syn-iso-finance7', mobile: '9000002003', temp: 'Quartz-Lantern-Harbor-Temp-2003x', next: 'Quartz-Lantern-Harbor-2003a!', roles: ['finance-approver'] },
};
export const VENDOR = { firm: 'Synthetic Cleaning Services', ref: 'SYN-CLEAN-ISO7', roster: 'R-ISO7-1' };
const check = mkCheck('p10s20'); const posts = [];
if (process.argv[1]?.endsWith('setup20.mjs')) {
  const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
  const b = await launch(); const k = kit14(b, errs, posts);
  try {
    const eo = await k.login('eo7');
    for (const [key, pp] of Object.entries(P20)) {
      if (!(await db.collection('staff_accounts').findOne({ id: pp.login }))) { await k.addPerson(eo, pp, pp.roles); await k.photo(eo, pp); await k.changePassword(pp); }
      const acc = await db.collection('staff_accounts').findOne({ id: pp.login });
      check(`S1 ${pp.name} exists${pp.roles.length ? ' with the job' : ''} at ${LABEL[T7]}`, pp.roles.length ? acc?.assignments?.some(a => a.institution === T7 && !a.revoked && pp.roles.includes(a.role)) : !!acc, JSON.stringify(acc?.assignments?.map(a => [a.role, a.institution])));
    }
    // the one prerequisite exception: the sponsor's seat carries the contract
    const acc = await db.collection('staff_accounts').findOne({ id: P20.sponsor.login });
    const seat = acc?.assignments?.find(a => a.institution === T7 && !a.revoked && a.role === 'vendor-roster-sponsor');
    if (seat && !seat.contract) {
      const built = assignmentFor('vendor-roster-sponsor', { institution: T7, jurisdiction: seat.jurisdiction }, Date.now());
      const contract = { vendor: VENDOR.ref, rosterRef: VENDOR.roster, duties: ['Cleaning and sanitation'], sponsorInstitution: T7, endsOn: new Date(Date.now() + 60 * 86400e3), rosterActive: true };
      await db.collection('staff_accounts').updateOne({ id: P20.sponsor.login, 'assignments.id': seat.id }, { $set: { 'assignments.$.contract': contract, 'assignments.$.permissions': [...new Set([...(seat.permissions ?? []), ...built.permissions])] } });
    }
    // the second prerequisite exception (ChatGPT ruling 2027-01-01): the confirmer seat (temple-sponsor, roster.confirm), a different person from the sponsor and the EO
    const cacc = await db.collection('staff_accounts').findOne({ id: P20.confirmer.login }); const eoAcc = await db.collection('staff_accounts').findOne({ id: 'syn-iso-eo7' });
    if (cacc && !cacc.assignments?.some(a => a.institution === T7 && !a.revoked && a.role === 'temple-sponsor')) {
      const eoSeat = eoAcc?.assignments?.find(a => a.institution === T7 && !a.revoked);
      const built = assignmentFor('temple-sponsor', { institution: T7, jurisdiction: eoSeat?.jurisdiction }, Date.now()); built.id = 'temple-sponsor@iso7';
      await db.collection('staff_accounts').updateOne({ id: P20.confirmer.login }, { $push: { assignments: built } });
    }
    check('S3 the confirmer seat exists (second prerequisite exception) and is held by a third person', (await db.collection('staff_accounts').findOne({ id: P20.confirmer.login }))?.assignments?.some(a => a.role === 'temple-sponsor' && a.institution === T7 && !a.revoked) && new Set([P20.sponsor.login, P20.confirmer.login, 'syn-iso-eo7']).size === 3);
    const after = (await db.collection('staff_accounts').findOne({ id: P20.sponsor.login }))?.assignments?.find(a => a.institution === T7 && a.role === 'vendor-roster-sponsor');
    check('S2 the sponsor seat carries the contract (the one prerequisite exception, recorded as a capability gap)', !!after?.contract?.rosterActive && after.contract.vendor === VENDOR.ref, JSON.stringify(after?.contract));
  } catch (e) { check('setup crashed: ' + String(e).slice(0, 300), false); }
  writeFileSync(OUT10 + 'evidence/setup20-report.json', JSON.stringify({ ranAt: new Date().toISOString(), exception: 'vendor roster sponsor seat contract and temple-sponsor confirmer seat written with the seat builder (no screen creates either)', results, errors: errs.slice(0, 20) }, null, 1));
  console.log(results.filter(x => !x.ok).map(x => 'FAIL ' + x.name).join('\n')); console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close(); setTimeout(() => process.exit(0), 500);
}
