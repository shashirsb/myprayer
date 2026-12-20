// The screens photographed per role (who is a key of the sessions file written by dev/browser/tenders-preview.ts).
export const screens = ({ t, ids, m }) => {
  const tn = (k, panel = '') => t + '/' + ids[k] + (panel ? '/' + panel : ''), ct = (k, panel = '') => t + '/contracts/' + ids[k] + (panel ? '/' + panel : '');
  return [
    ['finalOfficer', '01-today', t], ['finalOfficer', '02-tender-routed', tn('routed')], ['finalOfficer', '03-sanction', tn('routed', 'lifecycle')], ['finalOfficer', '04-award', tn('tender2', 'award')],
    ['finalOfficer', '05-bills', ct('c3', 'bills')], ['finalOfficer', '06-amendments', ct('c3', 'amendments')], ['finalOfficer', '07-challenge', m + '/challenge/' + ids.open5], ['finalOfficer', '08-market', m],
    ['finalOfficer', '09-rate-contract', m + '/rate-contract/' + ids.rcDraft], ['finalOfficer', '10-contract', ct('c3')], ['finalOfficer', '11-tender-in-progress', tn('tender1')],
    ['administrator', '01-today', t], ['administrator', '02-new-tender', t + '/new'], ['administrator', '03-tender-draft', tn('draft')], ['administrator', '04-vendors', t + '/vendors'],
    ['officer', '01-today', t], ['officer', '02-lifecycle', tn('sanctioned', 'lifecycle')], ['officer', '03-bids', tn('open1', 'bids')], ['officer', '04-open-bids', tn('tender1', 'lifecycle')],
    ['panel', '01-today', t], ['panel', '02-evaluation', tn('tender1', 'evaluation')],
    ['signer', '01-today', t], ['signer', '02-award', tn('tender2', 'award')], ['signerSmall', '01-award-above-limit', tn('tender2', 'award')],
    ['contractor', '01-today', t], ['contractor', '02-contract', ct('c3')], ['contractor', '03-milestones', ct('c3', 'milestones')], ['contractorAccept', '01-accept', ct('cDraft', 'lifecycle')],
    ['engineer', '01-today', t], ['engineer', '02-measurements', ct('c3', 'measurements')], ['certifier', '01-today', t], ['certifier', '02-milestones', ct('c3', 'milestones')],
    ['accountant', '01-today', t], ['accountant', '02-bills', ct('c3', 'bills')], ['finance', '01-today', t], ['finance', '02-bills', ct('c3', 'bills')],
    ['ministry1', '01-tenders', '/ministry/tenders'], ['ministryOperator', '01-rules', '/ministry/tenders/rules?jurisdiction=syn-dist-1'],
  ];
};
