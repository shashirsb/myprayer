// The addresses of the Government oversight (module 18) pages, for the temple and the Ministry. Every page is a full page; the old addresses stay valid.
const query = (q: Record<string, string | undefined>) => { const s = Object.entries(q).filter(([, v]) => v).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v!)).join('&'); return s ? '?' + s : ''; };
export const oversightUrl = '/temple/oversight';
export const oversightInboxUrl = oversightUrl + '/inbox';
export const templeFlagsUrl = oversightUrl + '/flags';
export const flagUrl = (id: string) => templeFlagsUrl + '/' + encodeURIComponent(id);
export const ministryOversightUrl = '/ministry/oversight';
export const ministryFlagsUrl = (q: Record<string, string | undefined> = {}) => ministryOversightUrl + '/flags' + query(q);
export const ministryFlagUrl = (id: string) => ministryOversightUrl + '/flags/' + encodeURIComponent(id);
export const ministryVisitsUrl = ministryOversightUrl + '/visits';
export const ministryVisitUrl = (id: string) => ministryVisitsUrl + '/' + encodeURIComponent(id);
export const ministryExportsUrl = ministryOversightUrl + '/exports';
export const ministryExportUrl = (id: string) => ministryExportsUrl + '/' + encodeURIComponent(id);
export const ministryOversightRulesUrl = ministryOversightUrl + '/rules';
export const ministryOversightRuleUrl = (id: string, jurisdiction?: string) => ministryOversightRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');
export const ministryPacksUrl = ministryOversightUrl + '/packs';
export const ministryPackUrl = (id: string) => ministryPacksUrl + '/' + encodeURIComponent(id);
export const ministryDisclosureUrl = (id: string) => ministryOversightUrl + '/disclosures/' + encodeURIComponent(id);
