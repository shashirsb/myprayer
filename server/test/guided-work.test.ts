import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingWorld } from './booking-world.ts';
import { reportingContact } from '../src/reporting-contact.ts';
import { handoff, milestonesPanel, ticketingReadiness, fundsReadiness } from '../src/module-milestones.ts';
import { matchesTask, taskWords } from '../src/workflow.ts';
import { demoTicketingSupervisor } from '../dev/demo.ts';

test('cashier can find a sale by task, resume it and see completion only after all originals print', async () => {
  // The counter only offers slots on the current IST day.
  const w = await bookingWorld({ gate: true }), { h } = w;
  const get = async (url: string) => (await h.request(url, w.cashier.a)).text;
  const home = await get('/temple?q=print%20tickets');
  const url = home.match(/href="([^"]+)">Sell tickets/)?.[1];
  assert.equal(url, '/temple/counter');
  const board = await get(url);
  assert.match(board, /data-sales-desk/);
  assert.doesNotMatch(board, /data-hold="/);
  const held = await w.hold('a', 2);
  const resume = (await get(url)).match(/<a href="([^"]+)" data-hold=/)?.[1];
  assert.equal(resume, '/temple/counter/holds/' + held.id);
  assert.match(await get(resume), /Choose how to pay/);
  const order = await w.order('a', held.id);
  assert.match(await get(resume), /Waiting for payment/);
  await w.capture('a', order);
  assert.match(await get(resume), /Payment received/);
  assert.doesNotMatch(await get(url), /data-hold="/);
  assert.ok((await get(url)).includes('data-paid-sale="'+held.id+'"'));
  assert.ok(!(await h.request(url,w.cashier.b)).text.includes(held.id));
  const receipt = w.receipts('a')[0];
  await h.stepUp(w.cashier.a, 'print:syn-counter-01');
  for (const n of [1, 2]) {
    const response = await h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 1, requestKey: 'print-guided-' + n, printer: 'syn-printer-01' });
    assert.equal(response.json().job.status, 'printed');
    assert.equal((await get(resume)).includes('data-sale-complete'), n === 2);
  }
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  assert.doesNotMatch((await h.request('/temple?q=sell%20tickets', supervisor)).text, />Sell tickets/);
});

test('expired reservations do not invite a cashier to collect money', async () => {
  const w = await bookingWorld(), held = await w.hold('a');
  w.h.freeze(Date.parse(held.expiresAt));
  const page = await w.h.request('/temple/counter/holds/' + held.id, w.cashier.a);
  assert.match(page.text, /Reservation expired/);
  assert.doesNotMatch(page.text, /data-form="order-create"/);
  assert.doesNotMatch((await w.h.request('/temple/counter', w.cashier.a)).text, /data-hold="/);
});

test('nearest active contact follows the exact assignment, skips vacancies, never crosses temples or reveals identifiers', () => {
  const at = new Date('2026-12-01');
  const assignment = (id: string) => ({ id, role: 'cashier', institution: 'A', permissions: [], validFrom: new Date('2026-01-01') });
  const position = (id: string, reportsTo: string, personId: string, name: string) => ({
    id, name, reportsTo, institution: 'A', kind: 'position' as const, status: 'active' as const,
    holder: { personId, assignmentId: id, since: '2026-01-01' }
  });
  const org = [position('one', 'two', 'self', 'Desk'), position('two', 'three', 'p2', 'Shift lead'), position('three', 'one', 'p3', 'Manager')];
  const workers = [{ institution: 'A', personId: 'p2', name: 'Asha', status: 'active' as const }];
  const people = [{ personId: 'p2', enabled: true, assignments: [assignment('two')] }, { personId: 'p3', enabled: true, assignments: [assignment('three')] }];
  const resolve = () => reportingContact('self', assignment('one'), at, org, workers, people);
  assert.equal(resolve(), 'Asha (Shift lead)');
  assert.equal(reportingContact('self', assignment('other'), at, org, workers, people), undefined);
  people[0].enabled = false;
  assert.equal(resolve(), 'Manager');
  org[2].institution = 'B';
  assert.equal(resolve(), undefined);
  org[2].institution = 'A';
  people[1].enabled = false;
  assert.equal(resolve(), undefined);
  people[0].enabled = true;
  people[0].assignments[0].validFrom = new Date('2027-01-01');
  assert.equal(resolve(), undefined);
});

test('milestones separate the reporting contact from the person who acts, and show actions only to the responsible role', () => {
  const ready = ticketingReadiness('not_requested', null);
  ready.contact = 'Shift lead <West>';
  const page = (role: string) => milestonesPanel(ready, 'Example', role, '/temple/counter?setup=1').page();
  assert.match(page('cashier'), /Contact Shift lead &lt;West&gt; first[^]*Executive Officer/);
  assert.doesNotMatch(page('cashier'), /href="\/temple\/catalogue"/);
  assert.match(page('executive-officer'), /Your turn[^]*Ask to open it/);
  assert.match(handoff(ticketingReadiness('not_requested', null), 'cashier'), /E-ticket administrator or the Executive Officer needs to ask to open E-tickets/);
  assert.match(handoff(fundsReadiness('not_requested', null, null), 'hundi-counter'), /Hundi administrator or the Executive Officer/);
});

test('task words match natural terms across module boundaries', () => {
  for (const [url, q] of [['accommodation', 'book a room'], ['stores', 'buy ingredients'], ['donations', 'donation receipt'], ['staffing', 'payroll'], ['gate', 'scan tickets']])
    assert.ok(matchesTask(q, taskWords('/temple/' + url)));
});

test('every temple and Ministry sidebar destination has an orientation, with different advice for each side of a review', async () => {
  const { orientation } = await import('../src/task-guidance.ts');
  const { templeNav } = await import('../src/temple.ts');
  const { ministryNav } = await import('../src/ministry.ts');
  const { allRoles, roleTemplate, assignmentWorkspace } = await import('../src/roles.ts');
  const caps = new Proxy({}, { get: () => true });
  const paths = new Set<string>();
  for (const role of allRoles()) {
    const active = { role, institution: 'syn-temple-a', permissions: [...roleTemplate(role)] };
    const nav = assignmentWorkspace(role) === 'ministry' ? ministryNav(active, caps as Parameters<typeof ministryNav>[1]) : templeNav(caps as Parameters<typeof templeNav>[0]);
    for (const group of nav) {
      if (group.id === 'overview') continue;
      for (const route of group.links ?? [group]) {
        if (!route.href) continue;
        paths.add(route.href);
        assert.ok(taskWords(route.href), 'Missing task search vocabulary for ' + route.href);
        assert.ok(orientation(route.href, active), route.href);
      }
    }
  }
  assert.ok(paths.size >= 60);
  assert.match(orientation('/ministry/modules', {role: 'registry-approver', permissions: ['registry.approve']}), /different officer/);
  assert.match(orientation('/ministry/modules', {role: 'registry-operator', permissions: ['registry.propose']}), /different registry officer/);
});

test('cashier sees the next cash handover action before and after accepting the opening float', async () => {
  const w = await bookingWorld(), { h } = w;
  const page = async () => (await h.request('/temple/counter/tills', w.cashier.a)).text;
  const daily = async (cookie: string) => {
    const home = await h.request('/temple?plan=end', cookie);
    const scope = home.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const data = await h.once('/temple/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(data.status, 200);
    return data.json();
  };
  assert.deepEqual((await daily(w.cashier.a)).closing, []);
  assert.match(await page(), /Opening cash needed/);
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const issued = await h.request('/v1/ticketing/tills/issue', supervisor, { counter: 'syn-counter-01', cashier: 'demo-operator', float: '100', requestKey: 'guided-till-001' });
  assert.equal(issued.status, 201, issued.text);
  assert.match(await page(), /Count your opening cash/);
  const accepted = await h.request('/v1/ticketing/tills/accept', w.cashier.a, { till: issued.json().till.id, count: '100' });
  assert.equal(accepted.status, 200);
  assert.match(await page(), /Your cash till is open[^]*Back to sales/);
  const open = await daily(w.cashier.a);
  assert.equal(open.closing[0].action, 'Close my till');
  assert.equal(open.closing[0].href, '/temple/counter/tills');
  assert.ok(!open.rows.some((r: {action:string}) => r.action === 'Close my till'));
  assert.deepEqual((await daily(supervisor)).closing, []);
  const closed = await h.request('/v1/ticketing/tills/close', w.cashier.a, { till: issued.json().till.id, denominations: { '100': 1 } });
  assert.equal(closed.status, 200, closed.text);
  assert.equal((await daily(w.cashier.a)).closing[0].action, 'Check handover');
  assert.ok((await daily(supervisor)).rows.some((r: {action:string}) => r.action === 'Review handovers'));
});

test('ticketing tasks follow the active role and keep sales separate from approvals',async()=>{
  const w=await bookingWorld({gate:true});
  const supervisor=await w.h.signIn(demoTicketingSupervisor,'ticketing-supervisor@temple-a');
  const tasks=async(cookie:string,url:string)=>{
    const response=await w.h.request(url,cookie);
    assert.equal(response.status,200);
    const bar=response.text.match(/<nav class="ticket-tasks[^"]*"[^]*?<\/nav>/)?.[0];
    assert.ok(bar);
    return bar;
  };
  const cashier=await tasks(w.cashier.a,'/temple/counter');
  assert.match(cashier,/Sell tickets/);
  assert.match(cashier,/My cash handover/);
  assert.doesNotMatch(cashier,/What each counter sells|Reprints|Counters and workers/);
  const manager=await tasks(supervisor,'/temple/counter/tickets');
  // CR-1 (approved 2026-12-19): one Counters line; What each counter sells is in its counter panel (and still at its own address).
  assert.match(manager,/href="\/temple\/counters">Counters</);
  assert.doesNotMatch(manager,/What each counter sells|Counters and workers|Counters and printers/);
  assert.match(manager,/<span>Set up<\/span>[^]*<span>Counters<\/span>[^]*<span>Every day<\/span>/,'three labelled groups');
  assert.doesNotMatch(manager,/Sell tickets/);
  const officer=await tasks(w.officer.a,'/temple/catalogue');
  assert.match(officer,/Tickets and prices/);
  assert.doesNotMatch(officer,/Sell tickets/);
});
