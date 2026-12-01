// Acceptance spec for the first temple ticketing release (modules 2-4). Every item is a TODO: none of this is built.
// Each maps to register items in docs/compliance/obligations-register.json. Passing these is necessary, not sufficient, for any readiness claim.
import test from 'node:test';

const todo = (name: string, trace: string) => test.todo(name + ' [' + trace + ']');

todo('tariff approval: a tariff change needs an approver other than its proposer and is effective-dated', 'RN-18.8-numbering; ENG-two-person-sensitive-changes');
todo('tariff approval: self-approval and out-of-scope approvers are rejected and evidenced', 'ENG-two-person-sensitive-changes');
todo('booking/payment: a duplicate payment callback does not create a second ticket', 'RN-18.8-numbering; RN-18.16-18-reconciliation');
todo('booking/payment: a failed or late callback is retained and replayed idempotently', 'RN-18.10-tamper-evident-log');
todo('ticket/receipt: numbers are unique and sequential per series, and a duplicate number is blocked', 'RN-18.8-numbering');
todo('ticket/receipt: the QR verifies against the server and an altered or foreign QR fails', 'RN-18.9-qr');
todo('print: printing happens on a named counter and printer assigned to the cashier, with fresh face/liveness step-up', 'RN-18.11-identity');
todo('print: an out-of-scope counter or unassigned cashier cannot print', 'RN-18.11-identity');
todo('reprint: needs a recorded reason and independent supervisor approval, and carries a DUPLICATE/REPRINT mark', 'RN-18.8-numbering');
todo('reprint: the operator cannot approve their own reprint', 'RN-18.11-identity; ENG-two-person-sensitive-changes');
todo('gate verification: a valid ticket admits once; a reused, refunded or other-temple ticket is refused', 'RN-18.9-qr');
todo('gate verification: offline gate scans replay in order and are flagged for scrutiny', 'RN-18.10-tamper-evident-log');
todo('refund/settlement: a refund is approved independently and reconciles to the counter, shift and day statements', 'RN-18.16-18-reconciliation');
todo('lineage: every step above is reconstructable by an auditor from the evidence chain and reaches the mart without duplicates', 'RN-18.23-audit-trail; ENG-outbox-lineage');
