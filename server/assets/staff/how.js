// A read-only guide, separate from the record drawer. Only the existing sidebar
// supplies destinations. Examples cannot post, edit or mark a real task complete.
import { takeSavedStage, recordProgress, liveStages, focusRecordAction, workflowIndex } from './journeys.js';
import { handoffFor } from './workflows.js';
import { stageNotes, stageButtons, guideExtras, taskCards, taskLabels, ticketTasks, topics, stories, counterGuide, artwork, shiftExample, examples } from './guides.js';

const submenus = {
  funds: { Donations:'Donation|Endowment|Online giving', Hundi:'Hundi|Hundi register|Count discrepancy', 'Valuables register':'Valuables|Valuable transfer|Valuable disposal|Appraisal evidence', Corrections:'Receipt correction', 'Certificates (sample)':'Donation certificate', Funds:'Funds' },
  accommodation: { 'Front desk':'Stay|Booking cancellation|Guest identity|Room deposit|Printed slip', Housekeeping:'Housekeeping|Room maintenance', 'Setup and rates':'Room setup|Rate|Room block' },
  prasada: { 'Counter and slots':'Meal service|Coupon cancellation|Meal availability', 'Kitchen production':'Kitchen|Kitchen stock|Meal dispatch' },
  oversight: { 'Red flags':'Oversight|Oversight escalation', 'Follow-up visits':'Visit', 'Evidence exports':'Evidence export' },
  eticketing: { 'Setup and catalogue':'Offering|Ticket slot|Offering revision|Offering settings|Online booking of an offering|Sankalpa details of an offering', 'Registry and modules':'Temple profile|Module activation|Module change', 'Statewide definitions':'Statewide catalogue' },
  counter: { 'Sell tickets':'Ticket sale|Release reservation', 'Find a sale':'Ticket sale|Reprint', Counter:'Ticket sale|Release reservation', 'Cash tills':'Cash handover', 'Reprint approvals':'Reprint' },
  refunds: { Refunds:'Refund', Settlement:'Bank settlement' },
  identity: { 'Staff and roster':'Staff access|Worker induction|Staff departure|Temporary access|Organisation structure|Officer succession|Delegation', 'Your access':'Access review', 'My assignment':'Workspace' },
  registry: { 'Onboard a temple':'New temple', 'Temples and changes':'Registry change|Temple profile|Module activation|Module change' },
  gate: { 'Gate scanner':'Gate enrolment|Gate access', 'Gate exceptions':'Admission exception' },
  rituals: { 'Ritual calendar':'Ritual|Service closure|Ritual statement|Ritual restrictions|Endowed service|Ritual supplies|Calendar source|Priest qualification',
    'Deity Home Booking':'Deity home visit|Deity day rate' },
};
// The module this page belongs to, as the server names it (src/layout.ts guideFor). A module that is not open has no menu entry, so its
// guide opens from this instead; `current` is the menu page whose tasks come first.
const pageGuide = () => {
  const { guide, guideLabel, guidePage } = document.body.dataset;
  return guide ? { id:guide, label:guideLabel, current:guidePage } : undefined;
};
// For less common tasks, explain what to check at this particular stage.
// These are checks, never instructions to approve or to bypass role separation.
function stageCheck(title) {
  if (/review|decision|approve|verify|confirm|inspect|witness/i.test(title))
    return 'Read the original request and compare it with the supporting evidence. If the decision belongs to another person, send them the reference and wait for their response.';
  if (/payment|settle|deposit|receipt|invoice|bill|amount|count|refund/i.test(title))
    return 'Compare the amount, date and reference with the original entry. Look for a receipt or a pending result before recording money again.';
  if (/assign|delegate|nominate|roster|custod/i.test(title))
    return 'Match the person to the correct location, dates and responsibility. Verify the assignment before handing over the work.';
  if (/publish|go live|release|activate|issue/i.test(title))
    return 'Check the approved version, audience and effective dates. Verify that the required reviews are complete before making anything available.';
  if (/close|cancel|withdraw|revoke|reject|remove|archive/i.test(title))
    return 'Check what is still open and who would be affected. Read the reason and confirm the record reference before making a final change.';
  if (/upload|attach|evidence|import|export/i.test(title))
    return 'Check the reference, file contents and scope. Make sure the evidence belongs to this record and check whether it is already attached or available.';
  if (/register|new|draft|create|propos|request|record|submit/i.test(title))
    return 'Check for an existing entry first. Enter details from the original document, review the required fields and keep the reference after saving.';
  return 'Read the current status and the available actions. Check that this step is still needed and use only the action offered for your assignment.';
}

const review = [
  ['Choose scope','Use the assigned district or temple. Confirm the reporting period and the type of record before comparing figures.','December · One temple'],
  ['Check evidence','Open the relevant entry. Compare its reference, status and dates with the supporting record.','Reference 014 · Evidence checked'],
  ['Follow up','Keep the reference and describe any discrepancy to the responsible officer. Recheck the outcome in the same scope.','Reference 014 · Follow-up reviewed'],
];
const ministryOperations = new Set(['registry','catalogue','oversight','identity','audit']);
const mainGuide = 'Counter sale and shift';
const oversight = 'Review and follow up';

export function choices(id, ministry, links) {
  const names = [...topics[id]];
  const preferred = Object.entries(submenus[id] || {}).find(([label]) => links.some(l => l.label === label));
  if (preferred) {
    const priority = preferred[1].split('|');
    names.sort((a,b) => Number(priority.includes(b)) - Number(priority.includes(a)));
  }
  if (id === 'users') names.unshift('Find a user or role');
  if (id==='catalogue' && links.some(l=>l.label==='Review queue')) names.unshift(...names.splice(names.indexOf('Offering'),1));
  if (id === 'counter' || id === 'gate') {
    if (links.some(l=>['Sell tickets','Find a sale','Counter','Cash tills','Gate scanner'].includes(l.label))) names.unshift(mainGuide);
    else names.push(mainGuide);
  }
  if (ministry && !ministryOperations.has(id)) names.unshift(oversight);
  if (id === 'governance') names.unshift(...names.splice(names.indexOf('Court order'),1));
  return [...new Set([...names,...(guideExtras[id] || [])])];
}

function destination(id, name, links) {
  const label = Object.entries(submenus[id] || {}).find(([,set]) => set.split('|').includes(name))?.[0];
  if (label) return links.find(l => l.label === label);
  return links.find(l => l.label !== 'Sign out');
}
const stageArt = ['ministry-registry','ministry-inspections','ministry-governance','ministry-audit','ticketing-6'];
function courtOrderSteps(links, contact) {
  const temple = links.find(l=>l.href==='/temple/governance');
  const ministry = links.find(l=>l.href==='/ministry/governance');
  const who = contact ? contact+' · Ministry Department secretariat' : 'Ministry Department secretariat for this temple';
  const register = ['Temple','Governance','Court orders'];
  const record = ['Ministry','Global administration','Choose a temple','Open temple','Record a court order'];
  return [
    {
      title:'Check the register', actor:'Executive Officer', heading:'Who enters a court order?', trail:register, link:temple,
      art:'scene-governance', items:[
        ['Find the case','Open Court orders. Compare the court, case number and order date. If the order exists, open it and use its number.'],
        ['Send a new order to the Ministry','Only the Department secretariat records a new order. Send the order copy, temple name, court, case number, parties and deadlines to '+who+'. Ask for the saved order number.'],
      ], samples:['High Court · WP 123/2026 · 10 December 2026','Please record the attached interim order for our temple and send back its reference.'],
      problem:'Why is there no Add button?', why:'The Executive Officer checks orders and follows up on temple directions. The Ministry maintains the register.',
      fix:'If Staff and governance says “Not open yet”, select Request and follow the activation steps. Once active, the secretariat uses '+record.join(' › ')+'.',
      done:'You have an existing order number or the secretariat has the details needed for entry.',
    },
    {
      title:'Record the order', actor:'Department secretariat', heading:'Enter the order for the correct temple', trail:record, link:ministry,
      art:'ministry-governance', items:[
        ['Check the assignment','In My assignment, choose Department secretariat. In Global administration choose the temple, select Open temple, then Record a court order. Check the temple name.'],
        ['Copy the order details','Enter the court, case number, kind, order date, parties and summary. Copy any directions using one line per direction, with the days allowed and the responsible side.'],
        ['Select Record order','Check the saved court and case number. Send the new reference to the Executive Officer.'],
        ['Later order, if received','Open the same order and choose Record a later order. Enter the effect, reference, date and note. Select Record and verify Later orders.'],
        ['Hearing, if scheduled','Open Hearing. Enter the date and purpose. Add the outcome after the hearing. Select Record hearing and check Hearings.'],
      ], samples:['Global administration › Open temple › Record a court order','Submit compliance report | 14 | temple','Compare the saved order date with the signed copy.','Later orders · Check the effect and date','Hearings · Check the next hearing date'],
      problem:'Cannot find Record a court order?', why:'A Ministry login alone is insufficient. The assignment needs case drafting access and a case docket.',
      fix:'Check My assignment and the selected temple. Ask the Ministry access administrator to verify the docket if the action is missing.',
      done:'The order has a number and appears in the temple register.',
    },
    {
      title:'Follow up', actor:'Executive Officer', heading:'Check what the temple must do', trail:['Temple','Governance','Directions and compliance'], link:temple,
      art:'ministry-inspections', items:[
        ['Check the reference','Find the saved order in Court orders. Open Directions and compliance and check the owner and due date for each direction.'],
        ['Report completed work','For a temple direction assigned to you, open it, select Report compliance, enter what was done and the evidence references, then select Report.'],
      ], samples:['Owner · Temple','Compliance report sent · Reference 123/2026'],
      problem:'No Report compliance form?', why:'An order may have no temple direction or may already be under review.',
      fix:'Check the owner and status. Send later orders and hearing updates to the secretariat with the existing reference.',
      done:'The report is visible for verification. Check back for the decision.',
    },
  ].map(step=>({...step,who,faq:[]}));
}
function offeringSteps(links) {
  const temple = ['E-tickets','Tickets and prices'];
  const rows = [
    ['Create item','Executive Officer',['Add item'],'The item appears as a draft.','Open the item and propose its price.'],
    ['Propose tariff','Executive Officer',['Select item','Propose New Tariff'],'The amount appears under Pending Proposal.','Give the item name to the approver shown under Next step.'],
    ['Approve tariff','Appointed Administrator',['Select item','Tariffs','Approve tariff'],'The price is active or scheduled. This does not submit the offering.','If the offering is a draft, ask the Executive Officer to submit it. Do not propose the price again.'],
    ['Submit offering','Executive Officer',['Select item','Submit for Ministry review'],'The status changes from Draft to Submitted for Ministry review.','Ask the Catalogue Reviewer for this jurisdiction to check the Ministry queue.'],
    ['Review offering','Catalogue Reviewer',['Ministry','Catalogue','Review queue','Local offerings awaiting review'],'The decision appears in the temple’s offering history.','If rejected, the Executive Officer checks the reason, corrects the item and resubmits. If approved, check listing and slots.'],
    ['Check slots','Executive Officer',['Select item','Slots and capacity'],'Check the date, open status and places remaining. The counter shows only today’s available slots.','If the item is not listed, check Ministry approval, the active tariff and module status.']
  ];
  return rows.map(([title,actor,path,done,fix],i)=>{
    const trail=i===4 ? path : i===0 ? ['E-tickets',...path] : [...temple,...path];
    const link=links.find(l=>i===4 ? l.href==='/ministry/catalogue' : l.label===(i===0?'Add a darshan or seva':'Tickets and prices'));
    const [action,sample]=stories.Offering[i];
    return {title,actor,trail,link,heading:title,art:['ticket-1','ticket-2','ticket-3','ticket-4','ministry-registry','ticket-6'][i],
      items:[['Choose the assignment',actor+' · '+(i===4?'Select the correct jurisdiction.':'Check the temple in the header.')],[title,action],['What happens next',fix]],
      samples:[actor,sample,rows[i+1]?.[1] || 'Counter · Check availability'],done,fix,faq:[],
      problem:'Price approved but still a draft?',why:'The temple approves the price. The Ministry approves the local offering separately. Statewide definitions skip the local submission and decision.',
      who:rows[i+1]?.[1] || 'E-ticket administrator'};
  });
}
export function walkthrough(id, name, links, contact) {
  if (taskCards[name]) return taskCards[name].map(([title,art,path,first,second,done],i)=>{
    const trail=path.split(' / ');
    const target=['E-ticketing','E-tickets'].includes(trail[1]) || ['Cash tills','Assign tickets'].includes(trail[2]) ? trail[2] : trail[1];
    // E-ticket pages are found by address too, so a renamed menu line still links (Cash tills is now Cash handover).
    const page={'Cash handover':'/temple/counter/tills','What each counter sells':'/temple/counter/tickets','Sell tickets':'/temple/counter'}[target];
    const link=links.find(l=>(l.label===target || target==='Counter' && l.href==='/temple/counter' || page && l.href===page) && l.href.startsWith(trail[0]==='Ministry'?'/ministry/':'/temple/'));
    if (name==='Staff access') {
      const [problem,why,fix]=[
        ['Already registered?', 'An account can hold more than one role.', 'Check People added or Staff before creating another account.'],
        ['Counter missing?', 'Cashiers can only use active counters at this temple.', 'Ask the E-ticket administrator to register or enable the counter.'],
        ['No Confirm button?', 'The person requesting access cannot confirm their own request.', 'Check the status. If it is already awaiting the Executive Officer, no further confirmation is needed.'],
        ['Which approval is final?', 'Every assignment needs an independent Executive Officer.', 'If district review is required, wait for the District Commissioner before asking the person to sign in.'],
        ['Request missing?', 'Only requests sent by the Executive Officer appear in the selected district.', 'Check My assignment and the temple district. Check Decided for completed requests.'],
      ][i];
      const section=['add-staff','added-people','roster-requests','roster-requests'][i];
      return {title,heading:title,art,trail,link,section,
        items:[['Start here',first],['Then',second]],done,actor:['Access Administrator','Access Administrator','Temple Sponsor','Executive Officer','District Commissioner'][i],
        direct:true,samples:[null,null],problem,why,fix,faq:i===0 || i===4 ? [
          ['Why can’t the new user sign in?', 'Check Roster requests for an approved role and valid dates. For normal sign-in, also check photo enrollment.'],
          ['Testing with Development test login?', 'Staff created here need the temporary password, even with a syn- username. Choose the approved role and check the temple and counter.']
        ]:[]};
    }
    const shift=name==='Close till';
    const items=shift ? counterGuide[5][4].slice(first,second) : [['Start here',first],['Then',second]];
    const help=shift ? counterGuide[5] : name==='Open a cash till' ? counterGuide[0] :
      name==='Ticket sale' ? counterGuide[i+1] : null;
    return {title,heading:title,art,trail,link,items,done,actor:'Step '+(i+1),direct:true,
      samples:items.map(()=>''),screenStart:shift?first:undefined,
      problem:help?.[5] || 'Cannot continue?',why:help?.[6] || (name==='Assign tickets'?
        'Only an E-ticket administrator can change which offerings the counter sells.':'Activation needs a request and a separate Ministry decision.'),
      fix:help?.[7] || (name==='Assign tickets'?stories['Counter setup'][3][0]:workflowIndex.get(name).hint),
      faq:help?.[10] || []};
  });
  if (name==='Offering') return offeringSteps(links);
  if (id === 'governance' && name === 'Court order') return courtOrderSteps(links,contact);
  if (name === 'Find a user or role') return [
    ['Create a new user','Select Add a person. Type the name, mobile, sign-in name and a temporary password, tick their roles and send. The Executive Officer approves; what the EO adds works at once.','Girish Shetty · Cashier · Counter 3','The person shows Waiting for the EO, then Active.'],
    ['Add or remove a role','Select Change roles on the person. Tick a role to add it, untick to remove it, then Save changes. Added roles wait for the EO; removed roles stop at once.','Bhagya Kamath · + Gate checker','The role shows Has it, or Waiting for the EO.'],
    ['Change your own roles','Select Change my roles on your own row. Anything you add for yourself always goes to the Executive Officer. The role you are signed in with can only be removed by someone else.','Lakshmi · + Hundi administrator','Your row shows Waiting for the EO.'],
    ['Remove a person','Select Change roles on the person, then Remove this person. Every role ends and they are signed out. Their history stays.','Suma Rai · Removed','The person moves to Removed.'],
  ].map(([title,description,sample,done])=>({
    art:'scene-staffing',title,heading:title,actor:'Temple directory',items:[[title,description]],samples:[sample],done,
    problem:'Cannot find the right person?',why:'Filters apply together and only show this temple.',
    fix:'Select Clear, check the temple and try the role alone. If the role is missing or expired, ask the access administrator to check the roster.',
    who:'Temple access administrator',link:links[0],faq:[],trail:['Users & Roles',title],
  }));
  if (name === mainGuide) return counterGuide.map(([art,title,actor,heading,items,problem,why,fix,who,done,faq],i) => {
    const target = ['Cash tills','Sell tickets','Sell tickets','Sell tickets','Gate scanner','Cash tills'][i];
    const link = links.find(l => l.label === target);
    const job = i === 4 ? 'Gate staff' : [0,5].includes(i) ? 'Cashier + supervisor' : 'Cashier';
    return { art,title,actor:job,heading,items,problem,why,fix,who,done,faq,link,
      trail:['E-ticket', i === 4 ? 'Gate' : 'Counter', ...['Cash tills','Sell tickets','Sell tickets → Payment','Sell tickets → Print tickets','Gate scanner','Cash tills → Close shift'][i].split(' → ')],
      samples:examples[i],closing:i===5 };
  });
  const link = name === oversight ? links[0] : name==='Counter setup' ? links.find(l=>l.label==='Devices') :
    id==='users' ? undefined : destination(id,name,links);
  const submenu=Object.entries(submenus[id] || {}).find(([,set])=>set.split('|').includes(name))?.[0];
  const route = workflowIndex.get(name);
  const stages = route?.stages || review.map(r=>r[0]);
  const hint = route?.hint || 'Check the temple, date range and record reference against the original evidence.';
  const fix = handoffFor(name) || 'Ask the officer responsible for this temple to verify the evidence and respond with the record reference.';
  return stages.map((title,i) => {
    const example = name === oversight ? review[i].slice(1) : stories[name]?.[i];
    const buttons=stageButtons[name]?.[title] || [];
    const part = i===0 ? 'Start' : i===stages.length-1 ? 'Finish' : 'Continue';
    const next = stages[i+1];
    const prior = stages[i-1];
    const heading = name === oversight ? title : name + ' · ' + title;
    const first = prior ? 'Find the same reference you used for “'+prior+'”. Read its latest status before continuing.' :
      'Check your active assignment. Find the right location and date, then check for an existing record before starting another.';
    const items = [
      [prior ? 'Find the previous step' : 'Find the right record',first],
      [title,example?.[0] || stageNotes[name]?.[title] || stageCheck(title)],
      [next ? 'Check before moving on' : 'Check the outcome',next ?
        'Check the saved result. Continue to “'+next+'” only if it applies and your role can perform it. Otherwise pass the reference to the responsible person.' :
        'Reopen the record and check the final status. Keep the reference. If the result is unclear, check before repeating the action.'],
    ];
    const section=name==='Counter setup' ? ['Register › Register counter','Register › Register printer','Printers not assigned to a counter › Assign printer','Counters › Assign tickets'][i] : '';
    const art = name==='Counter setup' ? ['print-counter','ticket-4','ticketing-4','ticket-2'][i] : i===0 ? artwork[id] || 'scene-'+id : stageArt[(i-1)%stageArt.length];
    const assigning = name==='Counter setup' && i===3;
    return { art,title,actor:part,heading,items,problem:'Unable to continue?',why:hint,fix,link:assigning ? links.find(l=>l.label==='Assign tickets') : link,faq:[],
      samples:[null,example?.[1],null],buttons,
      trail:assigning ? ['Services','Counter','Assign tickets'] : section ? ['Services','Devices',...section.split(' › ')] :
        id==='users' ? ['Services','Staff and roster'] : [link?.label || submenu].filter(Boolean),
      done:next ? 'Check that the record shows the result of “'+title+'” before handing it over.' :
        'Check the recorded outcome for “'+title+'” against the original request.' };
  });
}

function node(tag,text,cls) {
  const n=document.createElement(tag);
  if(text) n.textContent=text;
  if(cls) n.className=cls;
  return n;
}
function control(label,fn) {
  const b=node('button',label);
  b.type='button';
  b.addEventListener('click',fn);
  return b;
}
// Present the full template alongside the selected assignment. A role in the
// directory is not evidence that a particular user may act on this record.
function roleName(role) {
  return role.split('-').map(word=>word==='hrice' ? 'HRICE' : word[0].toUpperCase()+word.slice(1)).join(' ');
}

// Menu access and workflow authority are distinct. Keep contacts attached to
// the exact action that supplied them, including cross-workspace handoffs.
function contacts(data,index,role) {
  const people=data.owners?.[index]?.find(r=>r.role===role)?.contacts;
  if (!people) return data.names?.[role] || '';
  return people.map(p=>[p.name,p.login].filter(Boolean).join(' · ')+(p.you?' (you)':'')).join(', ');
}

function roleGuide(panel,data) {
  const roles=new Set([...data.moduleRoles,...data.steps.flatMap(s=>s.allRoles?[]:s.roles)]);
  const rows=node('div',null,'guide-directory');
  for (const role of roles) {
    const row=node('div',null,'guide-person');
    const who=node('div');
    who.append(node('b',roleName(role)+(role===data.current?' (you)':'')),
      node('small',(data.ministry.includes(role)?'Ministry':'Temple')+
        (data.moduleRoles.includes(role)?' · Module access':' · Related action')));
    const actions=node('div');
    const assigned=new Set();
    data.steps.forEach((step,index)=>{
      if (!step.allRoles && !step.roles.includes(role)) return;
      const text=contacts(data,index,role);
      if (text) assigned.add(text);
      const action=node('div');
      action.append(node('b',[step.responsibility,step.kind].filter(Boolean).join(' · ')+' · '),node('span',step.label));
      if (step.conditions.length) action.append(node('small',step.conditions.join('. ')));
      actions.append(action);
    });
    if (!actions.childElementCount) {
      actions.append(node('span','Menu access only for this workflow'));
      if (data.names?.[role]) assigned.add(data.names[role]);
    }
    if (assigned.size) who.append(node('small',[...assigned].join(' · ')));
    row.append(who,actions);
    rows.append(row);
  }
  const note='Your assignment, location, record status and approval limits still apply.'+
    (data.steps.some(s=>s.kind==='Delete')?'':' No delete action in this workflow. Closing or cancelling keeps the record.');
  panel.replaceChildren(rows,node('p',note));
  return roles.size;
}

function loadRoles(panel,group,workflow,signal,onRoles) {
  panel.replaceChildren(node('p','Checking roles…'));
  const scope=document.querySelector('meta[name="work-scope"]')?.content;
  fetch('/v1/guide-roles?'+new URLSearchParams({group,workflow}),{
    headers:{'x-work-scope':scope || ''},signal,cache:'no-store',
  }).then(async response=>{
    if (!response.ok) throw Error(String(response.status));
    const data=await response.json();
    if (!signal.aborted) onRoles(data);
  }).catch(error=>{
    if (signal.aborted) return;
    const retry=control('Retry',()=>loadRoles(panel,group,workflow,signal,onRoles));
    panel.replaceChildren(node('p',error.message==='409'?'Your assignment changed. Refresh this page to check roles.':'Roles could not be loaded. Check your connection and try again.'));
    if(error.message!=='409') panel.append(retry);
  });
}

// Rebuild from the currently rendered, authorised record on each open. Never
// join separate rows or carry a previous temple's progress into this guide.
const sources=new WeakMap();
function currentBody(){
  return document.querySelector('dialog[open] .drawer-layer .drawer-body') || document.querySelector('main [data-page-body]');
}
function recordsFor(body,id) {
  if (!body) return [];
  const records=recordProgress(body,topics[id]);
  for (const r of records) {
    const scope=r.row || body;
    if (!r.status) {
      const columns=r.row?.closest('table')?.tHead?.rows[0]?.cells;
      const index=columns ? [...columns].findIndex(c=>/^(status|state|stage)$/i.test(c.textContent.trim())) : -1;
      const cell=index>=0 ? r.row.cells[index] : null;
      const labels=[...scope.querySelectorAll('dl > dt')].filter(t=>/^status$/i.test(t.textContent.trim()));
      const source=cell || (!r.row && labels.length===1 && labels[0].nextElementSibling);
      // Only use status text. Contact controls sometimes sit inside the same cell.
      const text=source && (source.querySelector('.chip') || source).firstChild?.textContent?.trim();
      if(text && /^[a-zA-Z_ -]{2,46}$/.test(text)) r.display=text.replaceAll('_',' ');
    }
    r.history=[];
    if (!r.row) {
      const logs=scope.querySelectorAll('[data-history],[data-box-history]');
      const tables=[...scope.querySelectorAll('table')].filter(t=>/^(history|lineage|audit history|evidence events)$/i.test(t.caption?.textContent || ''));
      if (!logs.length && tables.length===1) r.history=[...tables[0].tBodies[0]?.rows ?? []].slice(-3).map(row=>[...row.cells].map(c=>c.textContent.trim()).join(' · '));
      if (logs.length===1) r.history=[...logs[0].children].slice(-3).map(li=>li.textContent.trim());
    }
    r.plan=liveStages(r.name,r.status,r.actions.map(a=>a.index));
    if (r.name==='Staff access' && r.row?.querySelector('[data-verification-skipped]')) {
      r.plan[2].done=false;
      r.plan[2].skipped=true;
    }
    if(r.name==='Court order' && r.status) {
      // The illustrated guide combines later orders and hearings under follow-up.
      r.plan=[{},{done:true},{index:2,available:true,label:'Check directions'}];
    }
    r.start=r.plan.find(s=>s.next)?.index ?? r.plan.find(s=>s.available)?.index ??
      r.plan.filter(s=>s.done).at(-1)?.index;
  }
  return records;
}
function mountProgress() {
  const body=currentBody();
  const nav=document.querySelector('#sidebar [data-nav-group] a[aria-current=page]')?.closest('[data-nav-group]');
  const id=nav?.dataset.navGroup;
  if (!body || !topics[id]) return;
  body.querySelectorAll('[data-live-progress]').forEach(el=>el.remove());
  if (body.querySelector('.acc-page')) return;
  const saved=takeSavedStage(topics[id]);
  if(saved && !body.querySelector('[data-offering-step]')) {
    const notice=node('div',null,'approval-next');
    notice.setAttribute('role','status');
    notice.append(node('b','Last action · '+saved.name+' › '+saved.stage+' recorded'));
    const review=node('button','Check the result and remaining steps');
    review.type='button';
    review.dataset.openGuide=id;
    sources.set(review,{saved});
    notice.append(review);
    body.prepend(notice);
  }
  const rows=new Map();
  for (const r of recordsFor(body,id)) {
    if (r.name==='Offering' && body.querySelector('[data-offering-step]')) continue;
    const host=r.row || r.el || r.form;
    if (!host || !r.plan.length) continue;
    if(rows.has(host) && rows.get(host).has(r.name)) continue;
    if(!rows.has(host)) rows.set(host,new Set());
    rows.get(host).add(r.name);
    const stage=r.plan[r.start];
    const text=stage?.next && stage.label ? 'Next · '+stage.label : stage?.available && stage.label ? 'Available · '+stage.label : 'View progress';
    const button=node('button',r.row ? 'Progress' : r.name+' · '+text+' ›','live-link');
    button.type='button';
    button.dataset.liveProgress='';
    button.dataset.openGuide=id;
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-label',[r.name,r.reference,text,'View progress'].filter(Boolean).join(' · '));
    sources.set(button,r);
    if (r.row) {
      const cell=r.row.cells[r.row.cells.length-1];
      if(cell) cell.append(button);
    }
    else if (r.el?.matches('[data-printing]')) r.el.querySelector('h2,h3')?.after(button);
    else if(r.el?.matches('[data-counter-status]')) r.el.querySelector('h2,h3')?.after(button);
    else if(host.matches('dd,dt')) host.append(button);
    else host.before(button);
  }
}
function liveSummary(panel,record,dialog) {
  panel.replaceChildren();
  panel.hidden=!record;
  if (!record) return;
  const status=(record.name==='Staff access' || record.el?.hasAttribute('data-kitchen-issue-status')) && record.status
    ? record.el?.querySelector('.chip')?.textContent || record.status.replaceAll('_',' ')
    : record.status.replaceAll('_',' ') || record.display;
  panel.append(node('b',[record.name,record.reference,status && 'Status · '+status].filter(Boolean).join(' / ')));
  if(record.el?.hasAttribute('data-kitchen-issue-status')) {
    const ack=record.el.querySelector('[data-issue-ack]');
    if(ack) panel.append(node('p',ack.textContent));
    if(record.status==='closed_successfully') panel.append(node('p','Received in full. No further action is needed for this issue.'));
    if(record.status==='discrepancy') panel.append(node('p','Review the shortage with Stores. Keep the original acknowledgement.'));
    if(record.status==='handed_out') { const to=record.el.querySelector('[data-handed-to]'); panel.append(node('p',(to?.textContent ? 'Handed out '+to.textContent+'. ' : '')+'No further action is needed.')); }
  }
  if(record.history.length) {
    const log=node('details');
    log.append(node('summary','Recent activity · '+record.history.at(-1).slice(0,120)));
    for(const event of record.history) log.append(node('p',event));
    panel.append(log);
  }
  const next=record.plan.find(s=>s.next);
  if(next) panel.append(node('p','Next step · '+next.label));
  if(record.el?.matches('[data-printing]')) {
    const blocker=record.el.querySelector('[data-print-blocked]');
    if(record.status==='check_jobs') panel.append(node('p','Check Print jobs before trying again. An original may already have been sent.'));
    if(blocker) panel.append(blocker.cloneNode(true));
    const help=record.el.querySelector('.approval-next:not([data-print-blocked])');
    if (help) panel.append(help.cloneNode(true));
  }
  if(record.el?.matches('[data-counter-status]')) {
    const setup=record.el.querySelector('[data-print-setup]');
    if(setup) panel.append(setup.cloneNode(true));
  }
  if(record.plan.some(s=>s.stopped)) panel.append(node('p','Check the recorded outcome and reason before starting again.'));
  if (!next && !record.actions.length && !record.plan.some(s=>s.done))
    panel.append(node('p','No action confirmed for this assignment. Check the record status and the responsible role on the selected step.'));
  for(const {form,label} of record.actions) {
    const link=control('Find “'+label+'”',()=>{dialog.close();focusRecordAction(form);});
    panel.append(link);
  }
  panel.append(node('small','Only verified steps show a check mark. Available actions are choices. Other steps may not apply.'));
}

function openGuide(trigger, opener = trigger) {
  const group=trigger?.closest('[data-nav-group]');
  const own=pageGuide();
  const id=trigger ? trigger.dataset.how : own?.id;
  if(!topics[id] || (!group && !own)) return;
  const label=group ? group.querySelector('summary').textContent.trim() : own.label;
  const links=!group ? [] : [...group.querySelectorAll('a:not([data-how])')].map(a=>({label:a.textContent.trim(),href:a.getAttribute('href')}));
  const ministry=document.body.dataset.workspace==='ministry';
  const role=document.querySelector('.topbar-role')?.textContent;
  const helper=document.querySelector('main .work-help p')?.textContent;
  const dialog=node('dialog',null,'how');
  dialog.setAttribute('aria-labelledby','how-title');
  const top=node('div',null,'how-top');
  const close=control('Close ×',()=>dialog.close());
  const title=node('b',label+'  /  How it works');
  title.id='how-title';
  top.append(title,node('span',role),close);
  const body=node('div',null,'how-body');
  const select=node('select');
  const picker=node('label',null,'guide-picker');
  const names=choices(id,ministry,links);
  // Prefer the current submenu when a worker opens help midway through a task.
  const current=group?.querySelector('a[aria-current=page]')?.textContent.trim() ?? (own?.id===id ? own.current : undefined);
  const task=id==='eticketing' && current==='Registry and modules' ? 'Ticketing activation' : submenus[id]?.[current]?.split('|')[0];
  if(task && names.includes(task) && ![mainGuide,oversight].includes(names[0])) {
    names.splice(names.indexOf(task),1);
    names.unshift(task);
  }
  const records=current ? recordsFor(currentBody(),id) : [];
  const source=sources.get(opener);
  const selected=source ? records.find(r=>r.name===source.name && r.row===source.row && r.el===source.el && r.form===source.form) :
    records.find(r=>r.el?.matches('[data-printing]')) || (records.length===1 ? records[0] : null);
  const ticketDesk=['counter','eticketing'].includes(id);
  const order=ticketDesk ? [...new Set([...ticketTasks,...names])] : names;
  for(const name of order) select.add(new Option(taskLabels[name] || name,name));
  select.value=ticketDesk && !ministry ? (current==='Cash tills'?'Open a cash till':
    current==='Assign tickets'?'Assign tickets':current==='Reprint approvals'?'Reprint':id==='counter'?'Ticket sale':task || 'Offering') : names[0];
  if(selected && names.includes(selected.name)) select.value=selected.name;
  if(source?.saved && names.includes(source.saved.name)) select.value=source.saved.name;
  const live=node('section',null,'live-summary');
  live.setAttribute('aria-label','Record progress');
  picker.append(node('span','All workflows ('+order.length+') ▾'),select);
  const head=node('div',null,'how-head');
  const tabs=node('nav',null,'guide-tasks');
  tabs.setAttribute('aria-label','Choose a walkthrough');
  for (const name of order) {
    const tab=control(taskLabels[name] || name,()=>{select.value=name;render();});
    tab.dataset.task=name;
    tabs.append(tab);
  }
  head.append(tabs);
  if (order.length>7) {
    select.setAttribute('aria-label','All workflows');
    tabs.append(picker);
  }
  const permissions=node('section',null,'guide-roles');
  permissions.setAttribute('aria-label','Workflow permissions');
  let request;
  dialog.addEventListener('close',()=>request?.abort(),{once:true});
  const trail=node('div',null,'how-trail');
  const cards=node('div',null,'how-cards');
  const details=node('div',null,'how-grid');
  const footer=node('div',null,'how-footer');
  const bar=node('div',null,'guide-switch');
  const stepTab=control('This step',()=>toggle(false));
  const allTab=control('All roles',()=>toggle(true));
  const status=node('div',null,'guide-status');
  const duty=node('div',null,'guide-duty');
  const handoff=node('div',null,'guide-handoff');
  status.setAttribute('role','status');
  bar.append(node('strong','Who can do what?'),stepTab,allTab);
  function toggle(all) {
    permissions.hidden=!all;
    details.hidden=footer.hidden=all;
    stepTab.setAttribute('aria-pressed',String(!all));
    allTab.setAttribute('aria-pressed',String(all));
  }
  body.append(head,trail,cards,live,bar,status,permissions,details,footer);
  dialog.append(top,body);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();opener.focus({preventScroll:true});},{once:true});
  function render() {
    request?.abort();
    request=new AbortController();
    const workflow=select.value;
    let loaded, activeIndex=0;
    allTab.textContent='All roles';
    permissions.replaceChildren();
    for(const [index,tab] of [...tabs.querySelectorAll('button')].entries()) {
      const active=tab.dataset.task===workflow;
      tab.setAttribute('aria-pressed',String(active));
      tab.hidden=index>=7 && !active;
    }
    const court=select.value==='Court order';
    const offering=select.value==='Offering';
    const matching=records.filter(r=>r.name===select.value);
    const saved=source?.saved?.name===select.value ? source.saved : null;
    const record=saved ? null : selected?.name===select.value ? selected : matching.length===1 ? matching[0] : null;

    const progress=offering && (document.querySelector('dialog[open] .drawer-layer [data-offering-step]') || document.querySelector('main [data-offering-step]'));
    const crossModule=(ticketDesk && ticketTasks.includes(workflow)) || taskCards[workflow];
    const destinations=crossModule ? [...document.querySelectorAll('#sidebar [data-nav-group] a:not([data-how])')]
      .map(a=>({label:a.textContent.trim(),href:a.getAttribute('href')})) : links;
    const steps=walkthrough(id,workflow,destinations,document.querySelector('main [data-order-contact]')?.textContent);
    // A Ministry view can describe temple work without pointing to a different
    // Ministry action as if it were the same form.
    const templeProcess=!court && !taskCards[workflow] && ministry && !ministryOperations.has(id) && select.value!==oversight;
    liveSummary(live,record,dialog);
    if(saved) {
      live.hidden=false;
      live.append(node('b','Last action · '+saved.stage+' recorded'),node('p','Check the outcome on the original record. Only continue if the next step applies.'));

    } else if(!record && matching.length>1) {
      live.hidden=false;
      live.append(node('b','Select Progress beside the specific record or action to see its details.'));
    }
    const gateStart=select.value===mainGuide && id==='gate';
    cards.replaceChildren();
    cards.classList.toggle('four-stages',steps.length===4);
    // The court explainer has introductory and handoff cards around the
    // actual record action. Do not label those as secretariat edits.
    function actionIndex(i) {
      if (court) return i===1 ? 0 : -1;
      return workflow===oversight ? 0 : i;
    }
    function updateDuty() {
      duty.replaceChildren();
      handoff.replaceChildren();
      const next=steps[activeIndex+1];
      const index=actionIndex(activeIndex+1);
      const follow=loaded?.steps[index];
      if (next && loaded && !(workflow==='Staff access' && record?.status==='approved' && index===4)) {
        const check=loaded.verification?.[index] ?? [];
        if(check.length) {
          handoff.append(node('strong','Before approval · Workflow Verifier'));
          handoff.append(node('p','Services → Verification queue'));
          handoff.append(node('small',check.map(p=>[p.name,p.login].filter(Boolean).join(' · ')).join(', ')));
          handoff.append(node('p',check.some(p=>p.you) ? 'If you submit this request, it goes directly to an independent approver.' :
            'One verifier checks the request. If the maker holds this duty too, the request goes straight to the approver.'));
        }
        handoff.append(node('strong','Next, if needed · '+next.title));
        if (!follow || follow.allRoles) handoff.append(node('p',follow?'All roles':next.actor));
        else for(const role of follow.roles) {
          const person=contacts(loaded,index,role);
          const row=node('p',roleName(role));
          if (person) row.append(node('small',person));
          handoff.append(row);
        }
      }
      const step=loaded?.steps[actionIndex(activeIndex)];
      if (!step) return;
      const actors=step.allRoles?'All roles':step.roles.map(roleName).join(' or ');
      duty.append(node('b',(step.responsibility || step.kind)+' · '+actors));
      if (!step.allRoles) {
        for (const role of step.roles) {
          const contact=contacts(loaded,actionIndex(activeIndex),role);
          if (contact) duty.append(node('p',roleName(role)+' · '+contact));
        }
      }
      if (step.conditions.length) duty.append(node('p',step.conditions.join('. ')));
      if (step.kind==='Review' && !step.allRoles && !step.roles.some(r=>contacts(loaded,actionIndex(activeIndex),r)))
        duty.append(node('p','No reviewer listed here. Ask your access administrator to check the assignment and approval limits.'));
    }
    function show(i,move=false) {
      activeIndex=i;
      toggle(false);
      updateDuty();
      const s=steps[i];
      const crumbs=court || offering || s.direct || s.trail[0]==='Services' || workflow===mainGuide ? [...s.trail] : templeProcess ? ['Temple workflow',select.value] : [...new Set([label,...s.trail])];
      trail.replaceChildren(node('strong','Where to find it'));
      if (!court && !offering && !templeProcess && !['Services','Ministry'].includes(crumbs[0])) crumbs.unshift('Services');
      crumbs.forEach((part,j)=>{
        if(j)trail.append(node('span','›'));
        trail.append(node('b',part));
      });
      if(s.link && !templeProcess && !court) {
        const a=node('a','Open '+s.link.label+' ↗');
        a.href=s.section ? s.link.href.split('#')[0]+'#'+s.section : s.link.href;
        trail.append(a);
      }
      [...cards.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      const left=node('div');
      const h=node('h3',s.heading);
      h.tabIndex=-1;
      left.append(node('small','Step '+(i+1)+' of '+steps.length),h,duty);
      const available=court ? [] : record?.actions.filter(a=>a.index===i).map(a=>a.label) || [];
      const buttons=available.length ? [...new Set(available)] : s.buttons;
      if (buttons?.length) {
        const options=node('div',null,'guide-controls');
        options.append(node('small',available.length?'On this record':'Look for'));
        for (const text of buttons) options.append(node('span',text));
        left.append(options);
      }
      const list=node('ol');
      s.items.forEach(([heading,description],j)=>{
        const li=node('li'),box=node('div');
        box.append(node('strong',heading),node('p',description));
        if(s.closing || s.screenStart!==undefined) box.append(shiftExample((s.screenStart ?? 0)+j));
        else if(s.samples[j]) {
          const fig=node('figure',null,'how-example');
          fig.append(node('small','Example'),node('b',s.samples[j]));
          box.append(fig);
        }
        li.append(box);
        list.append(li);
      });
      left.append(list);
      const right=node('aside');
      const finish=node('section',null,'how-finish');
      finish.append(node('strong',s.direct?'What happens next':'How you know it worked'),node('p',s.done));
      right.append(finish,handoff);
      if(templeProcess) right.append(node('p','This describes temple staff work. Choose Review and follow up for the Ministry view.'));
      else if(!court && !s.link) right.append(node('p','This destination is outside your current menu. Follow the handoff below.'));
      right.append(node('strong',s.problem),node('p',s.why),node('strong','What needs to happen'),node('p',s.fix));
      for(const [question,answer] of s.faq) {
        const entry=node('details');
        entry.append(node('summary',question),node('p',answer));
        right.append(entry);
      }
      if(s.who)right.append(node('strong','Who can help'),node('p',s.who));
      if(record && helper) right.append(node('p',helper));
      details.replaceChildren(left,right);
      const prev=control('← Previous',()=>show(i-1,true));
      prev.disabled=i===0;
      const next=(i+1)%steps.length;
      footer.replaceChildren(prev,node('span',(i+1)+' of '+steps.length),control(next ? steps[next].title+' →' : 'Back to start ↺',()=>show(next,true)));
      if(move)h.focus({preventScroll:true});
      dialog.scrollTop=0;
      const card=cards.children[i];
      cards.scrollLeft=card.offsetLeft-(cards.clientWidth-card.offsetWidth)/2;
    }
    steps.forEach((s,i)=>{
      const button=control('',()=>show(i));
      const img=node('img');
      img.src='/staff/art/'+s.art;
      img.alt='';
      button.append(img,node('span',String(i+1)),node('b',s.title),node('small',s.actor));
      if (offering && progress && Number(progress.dataset.offeringStep)===i) button.append(node('small','Next for this item','guide-current'));
      if(saved && (court ? 1 : saved.index)===i) button.append(node('small','Last recorded action','guide-current'));
      const state=record?.plan[i];
      if (state && !offering) {
        const badge=record.name==='Supplies' && record.status==='discrepancy' && i===4 ? 'Review required' : state.skipped ? 'Skipped' : state.done ? '✓ Completed' : state.next ? 'Next step' : state.available ? 'Available here' : state.optional ? 'If needed' : '';
        if(badge) button.append(node('small',badge,state.done?'live-done':'guide-current'));
      }
      cards.append(button);
    });
    loadRoles(status,id,workflow,request.signal,data=>{
      loaded=data;
      status.replaceChildren();
      allTab.textContent='All roles · '+roleGuide(permissions,data);
      [...cards.children].forEach((card,i)=>{
        const index=actionIndex(i);
        const step=data.steps[index];
        if (!step) {
          if (court && data.names?.['executive-officer'])
            card.append(node('small',data.names['executive-officer'],'step-person'));
          return;
        }
        const caption=card.querySelector('small');
        if (step.allRoles) { caption.textContent='All roles'; return; }
        const people=step.roles.map(r=>({role:r,person:contacts(data,index,r)}));
        const listed=people.filter(p=>p.person);
        const primary=listed.find(p=>p.role===data.current && step.current) || listed.find(p=>p.role==='ticketing-supervisor') || listed[0];
        caption.textContent=primary ? roleName(primary.role)+(people.length>1?' + '+(people.length-1)+' more':'') :
          people.length>3 ? people.length+' eligible roles' : step.roles.map(roleName).join(' or ');
        // Name the people responsible, each with their role (Shashi 2026-12-18). The full list, with sign-in names, stays under the step.
        const named=(data.owners?.[index] ?? []).filter(r=>step.roles.includes(r.role))
          .flatMap(r=>r.contacts.map(c=>({name:c.name || c.login,you:c.you,role:roleName(r.role)})));
        if (named.length) {
          named.sort((a,b)=>Number(!!b.you)-Number(!!a.you));
          caption.remove();
          const people=node('span',null,'step-people');
          for (const p of named.slice(0,3)) {
            const who=node('span',null,'step-person');
            who.append(node('strong',p.name+(p.you?' (you)':'')),node('small',p.role));
            people.append(who);
          }
          if (named.length>3) people.append(node('small','+'+(named.length-3)+' more · see step','step-more'));
          card.append(people);
          if (named.some(p=>p.you)) { card.append(node('em','Your step','step-yours')); card.dataset.yours=''; }
        } else if (primary) card.append(node('small',primary.person,'step-person'));
        if (offering && step.roles.length===1) {
          const actor=roleName(step.roles[0]);
          steps[i].items[0][1]=actor+' · '+(i===4?'Select the correct jurisdiction.':'Check the temple in the header.');
          steps[i].samples[0]=actor;
          if (i) steps[i-1].samples[2]=actor;
        }
      });
      if (offering) show(activeIndex,false); else updateDuty();
    });
    const follow=court && saved ? 1 : saved?.index;
    const staffStart = workflow==='Staff access' ? (id==='first-hires' ? 4 :
      ({'#add-staff':0,'#added-people':1,'#propose-assignment':1})[location.hash]) : undefined;
    show(saved && steps[follow] ? follow : staffStart!==undefined && !source ? staffStart : offering ? (progress ? Number(progress.dataset.offeringStep) : ministry ? 4 : 0) : gateStart ? 4 : (record?.start < steps.length ? record.start : 0));
  }
  select.onchange=render;
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.showModal();
  render();
}
// "How it works" in the side panel opens this page's own guide. Where a page has none, the link goes to the page of all guides.
if(typeof document!=='undefined') document.addEventListener('click',event=>{
  const side=event.target.closest?.('[data-side-guide]');
  if(!side || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const own=pageGuide();
  const id=own?.id ?? document.querySelector('#sidebar [data-nav-group] a[aria-current=page]')?.closest('[data-nav-group]')?.dataset.navGroup;
  const trigger=id && topics[id] && document.querySelector('#sidebar [data-how="'+CSS.escape(id)+'"]');
  if(!trigger && !(id && topics[id] && own)) return;
  event.preventDefault();
  openGuide(trigger || null, side);
});
if(typeof document!=='undefined') document.addEventListener('click',event=>{
  const shortcut=event.target.closest?.('[data-open-guide]');
  const trigger=shortcut ? document.querySelector('#sidebar [data-how="'+CSS.escape(shortcut.dataset.openGuide)+'"]') : event.target.closest?.('#sidebar [data-how]');
  if(!trigger && (!shortcut || shortcut.dataset.openGuide!==pageGuide()?.id))return;
  event.preventDefault();
  event.stopPropagation();
  openGuide(trigger, shortcut ?? trigger);
},true);

// Keep the guide for the active service one click away, even on a collapsed rail.
function mountPageGuide() {
  const head = document.querySelector('main .page-head');
  if (!head) return;
  // Page actions live inside the header, under the title, so the page opens with one compact block.
  const titleBlock = head.querySelector('.page-title > div:first-child');
  const row = head.nextElementSibling?.matches('.page-actions') ? head.nextElementSibling : head.querySelector('.page-title > .page-actions');
  // The module's one-line status (open, or setup only) sits under the title instead of hiding behind the header.
  const status = document.querySelector('main > .module-line');
  if (status && titleBlock) (titleBlock.querySelector('.subtitle') ?? titleBlock.querySelector('h1'))?.after(status);
  if (row && titleBlock) { row.classList.add('head-actions'); titleBlock.append(row); }
  const dock = helpDock();
  if (document.querySelector('main [data-open-guide].desk-guide')) return;
  const active = document.querySelector('#sidebar [data-nav-group] a[aria-current="page"]');
  const group = active?.closest('[data-nav-group]');
  const own = pageGuide();
  const id = own?.id ?? group?.dataset.navGroup;
  if (!id || !topics[id]) return;
  const button = node('button','How it works','desk-guide');
  button.type = 'button';
  button.dataset.openGuide = id;
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-label','How it works · '+(own?.label ?? group.querySelector('summary').textContent.trim()));
  // The guide always opens the help row, so it is in the same place on every page.
  if (dock) {
    dock.prepend(button);
    dock.hidden = false;
    // Many module pages carry their own steps and hide the help row. There the guide sits under the page title instead.
    if (button.getClientRects().length) return;
  }
  const actions = row ?? node('div',null,'page-actions');
  actions.append(button);
  if (!actions.isConnected) {
    if (titleBlock) { actions.classList.add('head-actions'); titleBlock.append(actions); }
    else head.after(actions);
  }
}

// Gather the page's help (who approves, who can help, find an action, rules) into one compact row under the title.
// The disclosures stay inside the page body, so lookups that read them keep working; open panels float below their button.
const docked = ':scope > :is(.approval-help,.work-help,.journey,details.note)';
function helpDock() {
  const body = document.querySelector('main [data-page-body]');
  if (!body) return null;
  let dock = body.querySelector(':scope > .page-help');
  if (!dock) {
    dock = node('div',null,'page-help');
    dock.setAttribute('role','group');
    dock.setAttribute('aria-label','Help for this page');
    dock.hidden = true;
    body.prepend(dock);
  }
  const gather = () => {
    for (const item of body.querySelectorAll(docked)) {
      // A step-by-step route guide is page content, not a help link.
      if (item.matches('.journey') && item.querySelector(':scope > :not(details)')) continue;
      for (const panel of [item,...item.querySelectorAll('details')]) if (panel.matches('details')) {
        panel.setAttribute('name','page-help');
        const summary = panel.querySelector(':scope > summary');
        if (summary && !summary.title) {
          summary.title = summary.textContent.trim();
          const label = node('span',null,'pill-text');
          label.append(...[...summary.childNodes].filter(n=>n.nodeType===3 || !n.matches?.('svg')));
          summary.append(label);
        }
      }
      dock.append(item);
    }
    for (const status of dock.querySelectorAll(':scope > .approval-next')) dock.after(status);
    if (body.firstElementChild !== dock) body.prepend(dock);
    dock.hidden = !dock.childElementCount;
  };
  gather();
  if (!body.dataset.helpDock) {
    body.dataset.helpDock = '1';
    new MutationObserver(gather).observe(body,{childList:true});
  }
  return dock;
}
if (typeof document !== 'undefined') document.addEventListener('toggle',event=>{
  const panel=event.target;
  if (!panel.matches?.('main .page-help details') || !panel.open) return;
  const box=panel.getBoundingClientRect(), main=document.querySelector('main')?.getBoundingClientRect();
  panel.classList.toggle('align-end', !!main && box.left + Math.min(560, innerWidth - 48) > main.right - 8);
},true);
if (typeof document !== 'undefined') document.addEventListener('click',event=>{
  for (const open of document.querySelectorAll('main .page-help details[open]'))
    if (!open.contains(event.target)) open.open = false;
});
if (typeof document !== 'undefined') {
  helpDock();
  mountPageGuide();
  mountProgress();
  document.addEventListener('myp:record-open',mountProgress);
  document.addEventListener('myp:main-updated',mountProgress);
  document.addEventListener('toggle',event=>{
    if(event.target.matches('details') && event.target.querySelector('form[data-drawer-form]')) mountProgress();
  },true);
  document.addEventListener('myp:main-updated',()=>{ helpDock(); mountPageGuide(); });
}
