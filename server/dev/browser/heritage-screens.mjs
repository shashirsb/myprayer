// The screens photographed per role (who is a key of the sessions file written by dev/browser/heritage-preview.ts).
export const screens = ({ a, pt, ids, temple }) => [
  ['administrator', '01-today', a], ['administrator', '02-ornaments', a + '/register'], ['administrator', '03-new-ornament', a + '/new'], ['administrator', '04-valuation', a + '/valuation'],
  ['administrator', '05-rituals', a + '/rituals'], ['administrator', '06-inspections', a + '/inspections'], ['administrator', '07-insurance', a + '/insurance'], ['administrator', '08-problems', a + '/incidents'], ['administrator', '09-history', a + '/history'],
  ['finalOfficer', '01-today', a], ['finalOfficer', '02-valuation', a + '/valuation'], ['finalOfficer', '03-revaluation', pt('necklace')], ['finalOfficer', '04-issue', pt('iRequested', 'issues')],
  ['finalOfficer', '05-countersign', pt('submitted', 'inspections')], ['finalOfficer', '06-cover', pt('cProposed', 'coverages')], ['finalOfficer', '07-discrepancy', pt('dMissing', 'discrepancies')], ['finalOfficer', '08-incident', pt('iDamage', 'incidents')],
  ['custodian', '01-my-work', a], ['custodian', '02-handover', pt('iAuthorised', 'issues')], ['custodian', '03-receive', pt('iOffered', 'issues')], ['custodian', '04-ornament', pt('kiritam')],
  ['clerk', '01-my-work', a], ['clerk', '02-new-ornament', a + '/new'], ['valuer', '01-my-work', a], ['valuer', '02-valuation', a + '/valuation'], ['accountant', '01-my-work', a], ['accountant', '02-insurance', a + '/insurance'],
  ['finance', '01-today', a], ['priest', '01-with-you', a], ['priest', '02-confirm', pt('iHanded', 'issues')], ['ministry1', '01-ministry', '/ministry/heritage'],
];
