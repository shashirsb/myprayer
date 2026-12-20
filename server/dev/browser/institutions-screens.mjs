// The screens photographed per role (who is a key of the sessions file written by dev/browser/institutions-preview.ts).
export const screens = ({ i, ids, temple }) => {
  const at = (kind, k) => `${i}/${kind}/${ids[k]}`;
  return [
    ['finalOfficer', '01-today', i], ['finalOfficer', '02-hall-decision', at('hall', 'hallNew')], ['finalOfficer', '03-price-decision', at('hall', 'hallPrice')], ['finalOfficer', '04-scheme-decision', at('scheme', 'schemeNew')],
    ['finalOfficer', '05-publication-decision', at('publication', 'pubDraft')], ['finalOfficer', '06-animal-decision', at('animal', 'animalWaiting')], ['finalOfficer', '07-notice-decision', at('card', 'cardWaiting')],
    ['finalOfficer', '08-class-certificates', at('course', 'courseOpen')], ['finalOfficer', '09-award-decision', at('application', 'appVerified')], ['finalOfficer', '10-partner-review', at('affiliate', 'affNew')],
    ['finalOfficer', '11-halls', i + '/mantapa'], ['finalOfficer', '12-scholarships', i + '/scholarships'], ['finalOfficer', '13-public-notices', i + '/cards'],
    ['supervisorFinal', '01-today', i], ['supervisorFinal', '02-new-hall', i + '/new-hall'], ['supervisorFinal', '03-new-programme', i + '/new-programme'], ['supervisorFinal', '04-programme', at('programme', 'past')],
    ['supervisorFinal', '05-classes', i + '/education'], ['supervisorFinal', '06-goshala', i + '/goshala'], ['supervisorFinal', '07-feed', i + '/feed'], ['supervisorFinal', '08-new-animal', i + '/new-animal'],
    ['supervisorFinal', '09-publications', i + '/publications'], ['supervisorFinal', '10-partners', i + '/affiliates'], ['supervisorFinal', '11-check-documents', at('application', 'appReceived')],
    ['officer', '01-today', i], ['officer', '02-hall-waiting', at('hall', 'hallNew')], ['officer', '03-new-scheme', i + '/new-scheme'], ['officer', '04-new-course', i + '/new-course'],
    ['approver', '01-today', i], ['accountant', '01-my-work', i], ['accountant', '02-take-advance', at('programme', 'wedding')], ['accountant', '03-pay-scholarship', at('application', 'appAwarded')],
    ['helpdesk', '01-my-work', i], ['helpdesk', '02-scheme-apply', at('scheme', 'schemeOpen')], ['teacher', '01-my-classes', i], ['teacher', '02-attendance', at('course', 'courseOpen')], ['teacher2', '01-my-work', i],
    ['ministry1', '01-institutions', '/ministry/institutions'], ['ministry1', '02-temple', '/ministry/institutions/temples/' + temple], ['operator', '03-rules', '/ministry/institutions/rules?jurisdiction=syn-dist-1'],
    ['operator', '04-rule', '/ministry/institutions/rules/IN-1?jurisdiction=syn-dist-1'],
  ];
};
