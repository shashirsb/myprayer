// The screens photographed per role (who is a key of the sessions file written by dev/browser/amenities-preview.ts).
export const screens = ({ a, pt, ids, temple }) => [
  ['administrator', '01-today', a], ['administrator', '02-counters', a + '/counters'], ['administrator', '03-prices', a + '/prices'], ['administrator', '04-claims', a + '/claims'],
  ['finalOfficer', '01-today', a], ['finalOfficer', '02-prices', a + '/prices'], ['finalOfficer', '03-claims', a + '/claims'], ['finalOfficer', '04-fees', pt('bag', 'fees')],
  ['finalOfficer', '05-services', a + '/services'], ['finalOfficer', '06-routes', a + '/routes'], ['finalOfficer', '07-footwear', pt('fw')], ['finalOfficer', '08-uncollected', pt('bag', 'unclaimed')],
  ['attendant', '01-today', a], ['attendant', '02-deposit', pt('fw', 'deposit')], ['barber', '01-today', a], ['supervisor', '01-today', a],
];
