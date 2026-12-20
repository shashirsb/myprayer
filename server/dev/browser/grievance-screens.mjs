// The screens photographed per role (who is a key of the sessions file written by dev/browser/grievance-preview.ts).
export const screens = ({ ids }) => {
  const g = '/temple/grievances', rec = id => g + '/support/' + ids[id], cs = id => g + '/cases/' + ids[id], m = '/ministry/grievances';
  return [
    ['deskA', '01-today', g], ['deskA', '02-complaints', g + '/cases'], ['deskA', '03-complaint', cs('cNew')], ['deskA', '04-record', g + '/new'], ['deskA', '05-hub', g + '/support'],
    ['deskA', '06-missing', g + '/missing'], ['deskA', '07-found', g + '/found'], ['deskA', '08-helpline', g + '/helpline'], ['deskA', '09-lists', g + '/lists'], ['deskA', '10-decisions', g + '/decisions'],
    ['deskA', '11-kannada', g + '?lang=kn'], ['deskA', '12-missing-child', rec('mChild')],
    ['desk2', '01-today', g], ['desk2', '02-decisions', g + '/decisions'], ['desk2', '03-block', rec('blockWaiting')], ['desk2', '04-release', rec('ring')],
    ['officerA', '01-my-work', g], ['officerA', '02-complaint', cs('cWithOfficer')], ['officerA', '03-complaints', g + '/cases'],
    ['finalOfficer', '01-today', g], ['finalOfficer', '02-decisions', g + '/decisions'], ['finalOfficer', '03-block', rec('blockWaiting')], ['finalOfficer', '04-release', rec('ring')], ['finalOfficer', '05-list', rec('exWaiting')],
    ['eo', '01-today', g], ['eo', '02-decisions', g + '/decisions'], ['eo', '03-list', rec('exWaiting')],
    ['administrator', '01-today', g], ['administrator', '02-decisions', g + '/decisions'],
    ['auditor', '01-today', g], ['auditor', '02-decisions', g + '/decisions'], ['auditor', '03-complaints', g + '/cases'],
    ['ministry1', '01-ministry', m], ['ministry1', '02-case', m + '/cases/' + ids.cLate], ['operator', '01-ministry', m],
  ];
};
