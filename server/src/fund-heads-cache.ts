// Temple-managed funds (TF-1): the temple's own funds, kept beside the fund store, and the policy with them applied. Separate from
// src/fund-heads.ts so the fund core can apply them without an import cycle.
import type { FundAccount, FundPolicy } from './fund-policy.ts';
import type { FundHead, FundStore } from './funds-store.ts';

// ---- The temple's funds, kept beside the store (policies are read synchronously everywhere; every change and every page refreshes it). ----
const cache = new WeakMap<object, Map<string, FundHead[]>>();
const cacheOf = (store: object) => { let c = cache.get(store); if (!c) cache.set(store, c = new Map()); return c; };
export const cachedHeads = (store: object, institution: string) => cache.get(store)?.get(institution);
export async function loadHeads(store: FundStore, institution?: string) {
  const list = await store.find('fundHeads', institution ? { institution } : {}, 10_000);
  const c = cacheOf(store);
  if (institution) c.set(institution, list.filter(h => h.institution === institution));
  else { c.clear(); for (const h of list) c.set(h.institution, [...(c.get(h.institution) ?? []), h]); }
  return list;
}

// The policy with the temple's own funds applied: starter funds renamed or stopped, temple funds added. Stopped funds leave the pick lists
// but keep their income account in the ledger map (old records post to it). The version changes with every approved change.
export function withHeads(base: FundPolicy, heads: FundHead[] | undefined): FundPolicy {
  if (!heads?.length) return base;
  const byId = new Map(heads.map(h => [h.fundId, h]));
  const funds: FundAccount[] = [];
  const fundIncome = { ...base.ledger.fundIncome };
  for (const f of base.funds) {
    const h = byId.get(f.id);
    if (!h) funds.push(f); else if (h.state === 'active') funds.push({ ...f, name: h.name });
  }
  const added: string[] = [];
  for (const h of heads) if (h.origin === 'temple') {
    fundIncome[h.fundId] = h.incomeCode;
    if (h.state === 'active') { funds.push({ id: h.fundId, name: h.name, kind: 'designated' }); added.push(h.fundId); }
  }
  const changes = heads.reduce((n, h) => n + h.version, 0);
  return { ...base, version: (base.version + '.tf' + changes).slice(0, 60), funds, ledger: { ...base.ledger, fundIncome },
    // A temple fund is certified like the starter funds (the certificate is a local sample; eligibility is departmental, FC-6).
    taxCertificate: { ...base.taxCertificate, eligibleFunds: [...new Set([...base.taxCertificate.eligibleFunds, ...added])] } };
}

