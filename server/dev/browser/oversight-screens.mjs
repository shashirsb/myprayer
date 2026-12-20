// The Government oversight screens photographed per role: [role, name, path]. Roles are the session names of test/oversight-contract-world.ts.
export const screens = ({ t, m, ids }) => [
  ['executiveOfficer', 'today', t], ['executiveOfficer', 'flags', t + '/flags'], ['executiveOfficer', 'flag-open', t + '/flags/' + ids.F1], ['executiveOfficer', 'flag-answered', t + '/flags/' + ids.F3], ['executiveOfficer', 'inbox', t + '/inbox'],
  ['administrator', 'today', t], ['administrator', 'flags', t + '/flags'],
  ['commissioner', 'today', m], ['commissioner', 'flags', m + '/flags?status=live'], ['commissioner', 'flag', m + '/flags/' + ids.F3], ['commissioner', 'visits', m + '/visits'], ['commissioner', 'exports', m + '/exports'], ['commissioner', 'packs', m + '/packs'], ['commissioner', 'rules', m + '/rules'],
  ['deputy', 'today', m], ['deputy', 'flag', m + '/flags/' + ids.F1], ['deputy', 'exports', m + '/exports'],
  ['secondDeputy', 'today', m], ['auditor', 'today', m], ['auditor', 'exports', m + '/exports/new'], ['inspector', 'today', m], ['inspector', 'visits', m + '/visits'], ['stateReader', 'today', m],
  ['registryApprover', 'today', m], ['ruleDecider', 'today', m],
];
