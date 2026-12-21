import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';

const { handoffFor } = await import(new URL('../assets/staff/workflows.js', import.meta.url).href);
const { routeFor, outcome, resolutionSteps } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
const src = new URL('../src/', import.meta.url);

// Inspect calls, including multiline forms, rather than counting items in the
// workflow registry. An unfamiliar generated name must have a mapped endpoint.
test('every staff form has a workflow, a current stage and guidance', t => {
  const misses = new Set<string>();
  const forms = new Set<string>();
  const workflows = new Set<string>();
  const original = new Set<string>();
  const files = new Set<string>();
  for (const file of readdirSync(src).filter(f => f.endsWith('.ts'))) {
    const source = readFileSync(new URL(file, src), 'utf8');
    const check = (name: string, action: string) => {
      const r = routeFor(name, action);
      if (!r) { misses.add([file, name, action].join(' ')); return; }
      assert.equal(r.stages[r.index], r.label);
      assert.ok(handoffFor(r.name), r.name);
      const plan = resolutionSteps(r, 409, 'record_changed', 'Contact your shift lead.');
      assert.ok(plan.includes(r.hint) && plan.includes(handoffFor(r.name)) && plan.includes('Contact your shift lead.'), r.name);
      assert.ok(r.stages.length >= 2 && r.hint?.length > 20, r.name);
      assert.ok(r.stages.every((s: string) => s.trim()), name);
      assert.doesNotMatch(outcome(name, action, {}), /undefined|^Saved\./);
      forms.add(name + ' ' + action);
      workflows.add(r.name);
      files.add(file);
    };
    const literal = (n: ts.Expression) => ts.isStringLiteralLike(n) ? n.text : '';
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const helper = node.expression.text;
        const [a,b] = node.arguments;
        if (a && b && (['form','staffForm','catalogueForm'].includes(helper) || (helper === 'sign' && file === 'heritage-pages.ts'))) {
          const url = literal(a);
          const name = literal(b);
          if (helper === 'form' && url.startsWith('/v1/')) {
            // The initial inventory counted both fixed names and literal prefixes of generated names.
            const key = name || (ts.isBinaryExpression(b) ? literal(b.left) : '');
            if (key) original.add(key);
          }
          if (helper === 'catalogueForm') check('', '/v1/catalogue/' + url);
          else if (file === 'registry-drawer.ts' || file === 'temple-profile-view.ts') check('', '/v1/registry/' + url);
          else if (file === 'ticketing-drawer.ts' || file === 'slots-drawer.ts') check(name, '/v1/ticketing/' + url);
          else if (helper === 'staffForm' || ['policy-view.ts','staff-view.ts','till-view.ts'].includes(file)) check(url, name);
          else if (ts.isConditionalExpression(b)) {
            check(literal(b.whenTrue), url);
            check(literal(b.whenFalse), url);
          } else if (url && (name || routeFor('', url))) check(name, url);
          else if (file === 'hospitality-view.ts' && url.startsWith('/v1/hospitality/module/')) {
            for (const prefix of ['accommodation','prasada']) check(prefix + literal((b as ts.BinaryExpression).right), url);
          } else if (file === 'device-view.ts' && url === '/v1/devices/status') {
            for (const kind of ['printer','counter']) for (const change of ['disable','enable']) check(kind + '-' + change, url);
          } else if (file === 'assets-lifecycle-pages.ts' && b.getText() === "kind + '-decide'") {
            for (const kind of ['valuation','disposal','transfer']) check(kind + '-decide', '');
          } else if (file === 'estate-lifecycle-pages.ts' && a.getText() === 'path') {
            for (const kind of ['auction','renewal','revision','closure']) check(kind + literal((b as ts.BinaryExpression).right), '');
          } else if (file === 'batch10-pages.ts' && a.getText() === 'readAction') {
            for (const match of source.matchAll(/inbox\(v.notifications, '([^']+)'/g)) check('', match[1]);
          } else if (!(file === 'heritage-pages.ts' && a.getText() === 'action' && b.getText() === 'name')) {
            misses.add(file + ' ' + node.getText().slice(0, 100));
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
    for (const [tag] of source.matchAll(/<form\b[^>]*>/g)) {
      const action = tag.match(/action="(\/v1\/[^"]+)"/)?.[1];
      if (action && !action.includes('$')) check(tag.match(/data-form="([^"]+)"/)?.[1] ?? '', action);
      else if (!action && /data-(gate-|agent-code|appraisal-details)/.test(tag)) check(tag.match(/data-[\w-]+/)![0], '');
    }
  }
  assert.deepEqual([...misses], []);
  assert.ok(original.size >= 618);
  t.diagnostic([original.size + ' original keys', forms.size + ' staff form variants', workflows.size + ' workflows', files.size + ' sources'].join(', '));
});

test('similar labels in different modules are resolved by the endpoint', () => {
  for (const [name, one, two] of [
    ['block-approve','accommodation/blocks/decide','grievances/support/blocks/decide'],
    ['transfer-receive','assets/transfers/receive','stores/transfers/receive'],
    ['bid-record','estate/auctions/bids','tenders/bids'],
    ['slot-create','ticketing/slots','prasada/slots'],
    ['revision-propose','catalogue/revisions/propose','estate/revisions'],
  ]) {
    assert.notEqual(routeFor(name, '/v1/' + one).name, routeFor(name, '/v1/' + two).name);
  }
  assert.equal(routeFor('unmapped-action', '/v1/new/module'), undefined);
  assert.doesNotMatch(outcome('booking-cancel', '', {}), /Check in|Check out/);
});

test('secondary staff pages and nested module routes have orientation', async () => {
  const { orientation } = await import('../src/task-guidance.ts');
  const missing = new Set<string>();
  for (const file of readdirSync(src).filter(f => f.endsWith('.ts'))) {
    const source = readFileSync(new URL(file, src), 'utf8');
    for (const [, path] of source.matchAll(/['"`](\/(?:temple|ministry)\/[a-z][-a-z]*)/g)) {
      if (path === '/ministry/art' || path === '/temple/logo') continue; // image routes, not pages
      if (!orientation(path, { role: '', permissions: [] })) missing.add(path);
    }
  }
  assert.deepEqual([...missing], []);
  assert.match(orientation('/temple/accommodation', { role: 'accommodation-worker', permissions: ['room.checkin'] }), /Arrivals.*Departures/);
  assert.match(orientation('/temple/accommodation/housekeeping', { role: 'accommodation-supervisor', permissions: ['room.ready.release'] }), /inspect/i);
  assert.match(orientation('/ministry/heritage', { role: 'ministry-auditor', permissions: [] }), /insurance gaps/);
});

test('blocked accommodation names the responsible officer without asking front desk staff to request activation', async () => {
  const { activationMilestones, handoff } = await import('../src/module-milestones.ts');
  const r = { label: 'Accommodation', module: 'accommodation', state: 'not_requested', open: false,
    milestones: activationMilestones('not_requested', null, null, undefined, 'accommodation') };
  assert.match(handoff(r, 'accommodation-worker'), /Accommodation administrator or the Executive Officer needs to ask to open Accommodation/);
  assert.match(handoff({ ...r, contact: 'Room supervisor' }, 'housekeeper'), /Contact Room supervisor first.*Executive Officer/);
  assert.match(handoff(r, 'executive-officer'), /Ask to open it/);
});

test('follow-up shortcuts require a fresh successful action and an unambiguous next form', async () => {
  const { nextOnRecord } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const unexpected = { querySelector() { assert.fail('Should not look for another action'); } };
  for (const result of [{ replayed: true }, { success: false }, { error: 'refused' }, { status: 'failed' }]) {
    nextOnRecord(unexpected, 'ingredient-create', '', result);
  }
  for (const key of ['booking-cancel', 'lot-receive', 'till-cancel', 'tender-cancel', 'request-reject']) {
    nextOnRecord(unexpected, key, '', {});
  }
  const form = { dataset: { form: 'lot-receive' }, getAttribute: () => '', hasAttribute: () => false,
    closest: () => null, getClientRects: () => [1], querySelector: () => ({ textContent: 'Receive lot' }) };
  for (const forms of [[], [form, form], [{ ...form, closest: () => true }], [{ ...form, querySelector: () => null }]]) {
    const root = { querySelector: () => ({ querySelector: () => null, querySelectorAll: () => forms,
      prepend() { assert.fail('Ambiguous or unavailable action'); } }) };
    nextOnRecord(root, 'ingredient-create', '', {});
  }
});
