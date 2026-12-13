// Read-only navigation checks against a disposable in-memory Karnataka application.
// Run from server with node dev/audit-workspace.mjs. No Docker or database is needed.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { karnatakaData } from './karnataka-data.ts';
import { choices as guideChoices } from '../assets/staff/how.js';
import { topics } from '../assets/staff/guides.js';
import { demoRefusals } from './guard.ts';

const blocked = demoRefusals({...process.env, MYPRAYER_DEMO_MODE:'local', MYPRAYER_ENVIRONMENT:'development'});
if (blocked.length) throw Error(blocked.join(', '));
const port = 19394;
const origin = 'http://localhost:' + port;
const password = randomBytes(24).toString('hex');
const { users, server } = await karnatakaData(new Date(), undefined, {origin,password});
server.listen(port,'127.0.0.1');
await once(server,'listening');
const guides = new Map(), reviews = new Set();
const roles = new Set(), groups = new Set(), failures = [];
let assignments = 0, links = 0, actions = 0, shortcuts = 0;
const hrefs = html => [...new Set([...html.matchAll(/href="(\/[^"]+)"/g)]
  .map(m => m[1].replaceAll('&amp;', '&')).filter(s => !s.includes('signout')))];
try {
  let offers = 0, switches = 0;
  for (const user of users) {
    const menus = new Map();
    const changes = [];
    let cookie = '';
    async function request(path, body, headers = {}) {
      assert.equal(new URL(path,origin).origin,origin);
      const res = await fetch(origin+path, {method:body?'POST':'GET',redirect:'manual',
        headers:{origin,cookie,...headers,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
      const session = res.headers.getSetCookie().find(c => c.startsWith('__Host-myp_session='));
      if (session) cookie = session.split(';')[0];
      const text = await res.text();
      if (body) assert.ok(res.ok,path+' '+res.status);
      return {code:res.status,text};
    }
    await request('/v1/dev/sign-in',{login:user.staffLogin,password});
    for (const a of user.assignments) {
      await request('/v1/assignment',{assignment:a.id});
      assignments++;
      roles.add(a.role);
      const root = a.institution === 'syn-state' ? '/ministry' : '/temple';
      const get = async path => {
        const {code,text} = await request(path);
        if (code !== 200) failures.push([a.id,path,code]);
        return text;
      };
      const home = await get(root);
      const sidebar = home.match(/<nav class="sidebar".*?<\/nav>/s)?.[0];
      assert.ok(sidebar,a.id);
      const routes = hrefs(sidebar).filter(s => s !== root);
      for (const desk of ['tasks','services','guides']) assert.ok(routes.includes(root+'?desk='+desk),a.id+' '+desk);
      // The dynamic workload can advertise deeper links than the sidebar.
      const mainHome = home.match(/<main .*?<\/main>/s)?.[0] ?? '';
      const extras = new Set(hrefs(mainHome).filter(url => !routes.includes(url) && !url.includes('manage=')));
      const scope = home.match(/name="work-scope" content="([^"]+)"/)?.[1];
      assert.ok(scope, a.id);
      menus.set(a.id, routes);
      const choices = await fetch(origin+'/v1/assignment-tasks',{headers:{cookie,'x-work-scope':scope}});
      assert.equal(choices.status,200);
      const { tasks } = await choices.json();
      for (const choice of tasks) {
        assert.ok(user.assignments.some(b=>b.id===choice.assignment && b.id!==a.id && b.institution===a.institution && b.jurisdiction===a.jurisdiction));
        changes.push(choice);
        offers++;
      }
      const response = await fetch(origin+root+'/workload', {headers:{cookie,'x-work-scope':scope}});
      assert.equal(response.status,200,a.id+' workload');
      const work = await response.json();
      assert.equal(work.role,a.role);
      assert.equal(work.names[a.role],user.displayName);
      const local = users.filter(u=>u.assignments.some(x=>x.institution===a.institution));
      const checkNames = names => {
        for (const [role,name] of Object.entries(names)) {
          assert.ok(local.some(u=>u.displayName===name && u.assignments.some(x=>x.institution===a.institution && x.role===role)),a.id+' '+role);
        }
      };
      checkNames(work.names);
      if (a.role==='cashier') {
        if (work.setup.some(x=>x.label==='Counter')) {
          assert.equal(work.opening,undefined);
          assert.ok(!work.reviews.some(x=>x.key==='counter'));
        } else {
          assert.equal(work.opening.role,'ticketing-supervisor');
          assert.ok(work.names[work.opening.role]);
          extras.add(work.opening.href);
        }
      }
      if (a.role==='executive-officer' && work.reviews.some(x=>x.key==='rituals')) {
        assert.ok(work.names['ritual-lead']);
        assert.ok(work.reviews.some(x=>x.key==='staffing' && !x.secondary));
      }
      for (const item of [...work.rows,...work.setup,...work.reviews,...work.closing]) {
        if (item.href && !routes.includes(item.href)) extras.add(item.href);
      }
      for (const url of extras) {
        await get(url);
        shortcuts++;
      }
      for (const path of routes) {
        const html = await get(path);
        links++;
        if (path === '/temple/governance') {
          if (html.includes('data-new-court-order')) failures.push([a.id,path,'temple offered Ministry entry']);
          const contact = html.match(/data-order-contact>([^<]+)</)?.[1];
          const expected = users.find(u=>u.assignments.some(x=>x.role==='department-secretariat'))?.displayName;
          if (contact !== (a.role==='executive-officer' ? expected : undefined)) failures.push([a.id,path,'wrong court order contact']);
        }
        if (path.endsWith('?desk=guides')) {
          for (const [,id] of sidebar.matchAll(/data-nav-group="([^"]+)"/g)) {
            groups.add(id);
            const review = await request('/v1/guide-roles?reviews=1&group='+id, undefined, {'x-work-scope':scope});
            assert.equal(review.code,200,a.id+' '+id);
            for (const stage of JSON.parse(review.text).stages) {
              reviews.add(stage.workflow+' / '+stage.label);
              assert.ok(stage.reviewers.length,stage.workflow);
              for (const reviewer of stage.reviewers) for (const contact of reviewer.contacts) {
                const person=users.find(u=>u.staffLogin===contact.login);
                assert.equal(person?.displayName,contact.name);
                assert.ok(person?.assignments.some(x=>x.role===reviewer.role &&
                  x.institution===(reviewer.ministry?'syn-state':a.institution) &&
                  (!x.jurisdiction || x.jurisdiction===a.jurisdiction)),a.id+' '+contact.login);
              }
              if (id==='eticketing' && a.role==='executive-officer' && stage.label==='Rate review') {
                assert.equal(stage.reviewers[0].role,'appointed-administrator');
                assert.equal(stage.reviewers[0].contacts[0]?.login,local.find(u=>u.assignments.some(x=>x.role==='appointed-administrator')).staffLogin);
              }
            }
            for (const workflow of guideChoices(id,root==='/ministry',[])) {
              const key = new URLSearchParams({group:id,workflow}).toString();
              if (guides.has(key)) {
                if (!guides.get(key).includes(a.role)) failures.push([a.id,id,workflow,'role missing from module']);
                continue;
              }
              const result = await request('/v1/guide-roles?'+key, undefined, {'x-work-scope':scope});
              const guide = JSON.parse(result.text);
              if (result.code !== 200 || guide.current !== a.role || !guide.moduleRoles.includes(a.role) || !guide.steps.every(step=>step.roles.length)) {
                failures.push([a.id,id,workflow,'incomplete role guide',result.code]);
              }
              if (guide.owners) assert.deepEqual(guide.owners.map(row=>row.map(person=>person.role)),guide.steps.map(step=>step.allRoles ? [] : step.roles));
              if (id==='eticketing' && workflow==='Offering') {
                const officer=local.find(u=>u.assignments.some(x=>x.role==='executive-officer'));
                assert.equal(guide.officer[0].login,officer.staffLogin);
              }
              checkNames(guide.names);
              assert.equal(guide.names[a.role],user.displayName);
              guides.set(key,guide.moduleRoles ?? []);
            }
            if (!topics[id] || !html.includes('data-open-guide="'+id+'"')) failures.push([a.id,id,'guide missing']);
          }
        }
        if (path.endsWith('?desk=services')) {
          const main = html.match(/<main .*?<\/main>/s)?.[0] ?? '';
          for (const url of hrefs(main)) if (!routes.includes(url)) failures.push([a.id,url,'extra service']);
        }
      }
      if (root === '/ministry') {
        for (const [,id] of home.matchAll(/<option value="(syn-temple-[ab])"/g)) {
          const hub = '/ministry?manage='+id;
          const html = await get(hub);
          const scoped = hrefs(html).filter(s=>s.startsWith(hub+'&'));
          if (scoped.includes(hub+'&task=order') !== (a.role==='department-secretariat')) failures.push([a.id,hub,'court order access']);
          for (const path of scoped) {
            const page = await get(path);
            if (!page.includes('aria-label="Temple administration"')) failures.push([a.id,path,'missing temple context']);
            if (path.endsWith('&task=order') && !page.includes('governance-order-new')) failures.push([a.id,path,'missing court order form']);
            actions++;
          }
        }
      }
      // Exercise a real rotation after the remaining checks on the current session.
      if (tasks.length) {
        const { assignment, href, task } = tasks[0];
        const switched = await request('/v1/assignment-task', { assignment, href, task }, { 'x-work-scope': scope });
        assert.equal(JSON.parse(switched.text).destination, href);
        await get(href);
        switches++;
      }
    }
    for (const task of changes) {
      if (!menus.get(task.assignment)?.includes(task.href)) failures.push([task.assignment,task.href,'outside destination menu']);
    }
    await request('/v1/sign-out',{});
  }
  console.log({reviews:reviews.size,guides:guides.size,accounts:users.length,assignments,roles:roles.size,groups:groups.size,links,actions,shortcuts,offers,switches,failures:failures.length});
  assert.deepEqual(failures,[]);
} finally {
  server.close();
}
