import test from 'node:test';
import assert from 'node:assert/strict';
import { demoLogin, demoRegistryOperator, demoRegistryApprover, demoGovSecretariat, demoGovInspector } from '../dev/demo.ts';
import { adminUrl } from '../src/ministry-admin.ts';
import { harness } from './demo-harness.ts';

test('Ministry administration defaults to all authorized temples and keeps temple choices local to each URL',async()=>{
  const h=await harness();
  const user=await h.signIn(demoRegistryOperator,'registry-operator@syn-state');
  const home=await h.request('/ministry',user);
  assert.match(home.text,/Global administration/);
  for(const id of ['a','b','c']) assert.ok(home.text.includes('value="syn-temple-'+id+'"'));
  assert.match(home.text,/Browse all temples in scope \(3\)/);
  const hub=await h.request(adminUrl('syn-temple-a'),user);
  assert.match(hub.text,/Actions for this temple/);
  assert.match(hub.text,/task=modules/);
  assert.doesNotMatch(hub.text,/task=governance|task=inspection/);
  for(const task of ['funds','hospitality','modules','registry','grievances']){
    for(const id of ['a','b']){
      const result=await h.request(adminUrl('syn-temple-'+id,task),user);
      assert.equal(result.status,200,task);
      const scope=result.text.match(/<section class="ministry-scope" id="administration"[^]*?<\/section>/);
      assert.ok(scope,task);
      const body=result.text.slice(scope.index!+scope[0].length);
      assert.doesNotMatch(body,id==='a'?/Synthetic Temple B/:/Synthetic Temple A/);
      assert.doesNotMatch(body,/value="syn-temple-c"/);
    }
  }
  assert.match((await h.request('/ministry',user)).text,/Global administration/);
});

test('district administration and role-specific actions reject forged, ambiguous and unauthorized choices',async()=>{
  const h=await harness();
  const district=await h.signIn(demoRegistryApprover,'registry-approver@syn-state@syn-dist-1');
  const page=await h.request('/ministry',district);
  assert.match(page.text,/Synthetic Temple A/);
  assert.doesNotMatch(page.text,/Synthetic Temple C/);
  for(const url of [adminUrl('syn-temple-c'),adminUrl('syn-temple-c','modules'),adminUrl('syn-temple-a','case'),
    '/ministry?manage=syn-temple-a&manage=syn-temple-b','/ministry?task=modules',adminUrl('missing','funds')])
    assert.equal((await h.request(url,district)).status,404,url);
  const seat=await h.signIn(demoGovSecretariat,'department-secretariat@syn-state');
  const inspector=await h.signIn(demoGovInspector,'inspector@syn-state@syn-dist-1');
  for(const [session,task] of [[seat,'case'],[seat,'order'],[inspector,'inspection']]){
    const page=await h.request(adminUrl('syn-temple-a',task),session);
    assert.equal(page.status,200,task);
    assert.match(page.text,/name="temple" value="syn-temple-a"/);
    assert.doesNotMatch(page.text,/<select name="temple"/);
  }
});

test('statewide oversight can follow every advertised action at one temple',async()=>{
  const h=await harness();
  const seat=await h.signIn(demoLogin,'state-oversight-reader@state');
  const page=await h.request(adminUrl('syn-temple-a'),seat);
  const routes=[...page.text.matchAll(/href="(\/ministry\?manage=syn-temple-a&amp;task=[a-z]+)"/g)].map(x=>x[1].replace('&amp;','&'));
  assert.ok(routes.length>=12);
  assert.ok(routes.includes(adminUrl('syn-temple-a','flags')));
  for(const route of routes) assert.equal((await h.request(route,seat)).status,200,route);
});
