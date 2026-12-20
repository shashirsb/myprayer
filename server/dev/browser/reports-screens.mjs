// The screens photographed per role (who is a key of the sessions file written by dev/browser/reports-preview.ts).
export const screens = ({ today }) => {
  const t = '/temple/reports', p = `from=${today.slice(0, 8)}01&to=${today}`;
  return [
    ['executiveOfficer', '01-today', t], ['executiveOfficer', '02-register', t + '/register'], ['executiveOfficer', '03-tickets', t + '/tickets'], ['executiveOfficer', '04-transactions', t + '/transactions'],
    ['executiveOfficer', '05-money-out', t + '/payments'], ['executiveOfficer', '06-register-one-module', `${t}/register?report=summary&module=accommodation&${p}`],
    ['executiveOfficer', '07-old-address', `${t}?report=transactions&module=eticket&${p}`],
    ['accountant', '01-today', t], ['financeApprover', '01-today', t], ['administrator', '01-today', t], ['cashier', '01-refused', t],
    ['ministryFinance', '01-temples', '/ministry/reports'], ['ministryFinance', '02-summary', '/ministry/reports?temple=syn-temple-a'], ['ministryDistrict2', '01-temples', '/ministry/reports'],
  ];
};
