const status = document.querySelector('#status');
const firstFactor = document.querySelector('#first-factor');
const photo = document.querySelector('#photo-step');
const assignment = document.querySelector('#assignment-step');
const restart = document.querySelector('#restart');
const otpForm = document.querySelector('#otp-verify');
const demoCode = document.querySelector('#demo-code');
let challengeId = '';
let busy = false;
let stream;
let center;
let direction;
const preview = document.querySelector('#preview');
const frame = document.querySelector('#frame');
const instruction = document.querySelector('#instruction');

function stopCamera() {
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  center = undefined;
  preview.srcObject = null;
}
window.addEventListener('pagehide', stopCamera);

async function request(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    // A temporary password only lets the person choose their own: go straight to that page.
    if (body.error === 'password_change_required') { stopCamera(); location.href = '/staff/change-password'; await new Promise(() => {}); }
    throw Object.assign(new Error('request failed'), { code: body.error, expectedOrigin: body.expectedOrigin });
  }
  return response.json();
}

// The three steps (identity, photo check, role) are shown as a progress line. Choosing the role opens out to the full width with the
// temple sketch as a banner; identity and photo keep the sign-in sketch beside the form. Presentation only: the requests are unchanged.
const steps = ['identity', 'photo', 'role'];
const signinTitle = document.querySelector('#signin-title');
function stage(section, message) {
  for (const candidate of [firstFactor, photo, assignment]) candidate.hidden = candidate !== section;
  restart.hidden = section === firstFactor;
  const current = section === firstFactor ? 0 : section === photo ? 1 : 2;
  document.querySelectorAll('.signin-steps li').forEach(li => {
    const index = steps.indexOf(li.dataset.step);
    li.classList.toggle('done', index < current);
    if (index === current) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  document.body.classList.toggle('choosing', section === assignment);
  signinTitle.textContent = section === assignment ? 'What are you working as today?' : section === photo ? 'Photo check' : 'Staff sign-in';
  status.textContent = message;
}

// Show or hide the password while typing it (a checkbox, so the form's only button is still the one that submits).
document.querySelectorAll('[data-reveal]').forEach(box => box.addEventListener('change', () => {
  const input = box.closest('form').querySelector('input[name=password]');
  input.type = box.checked ? 'text' : 'password';
}));

// ---- Role cards: one card per assignment, grouped by workspace, each with an approved pencil sketch of the work. A sketch is used at
// most once on the page; when the pool runs out the card has no picture. The cards drive the (visually hidden) select, which is what
// the form submits, so the request is exactly the one the select made before.
const sketchFor = [
  [/ritual|priest|archaka/, ['scene-rituals', 'module-4']], [/ticket|catalogue/, ['ticketing-1', 'ticket-1', 'module-1']],
  [/cashier|print|counter-?operator/, ['print-counter', 'ticketing-3', 'ticket-3']], [/gate|crowd|queue/, ['ticketing-4', 'ticket-4', 'ministry-performance']],
  [/donation|hundi/, ['scene-funds', 'module-2']], [/account|finance|grant|treasur/, ['ministry-finance', 'ticket-6', 'ticketing-6']],
  [/audit/, ['ministry-audit', 'ticketing-6']], [/housekeep/, ['scene-housekeeping', 'stay-5']],
  [/accommodation|room|stay/, ['scene-accommodation', 'stay-3', 'stay-2', 'stay-4', 'module-3']], [/kitchen|meal|prasada|cook/, ['scene-kitchen', 'scene-prasada', 'module-5']],
  [/maintenance|asset-custodian|technician/, ['scene-assets', 'module-6', 'stay-6']], [/valuer|heritage|jewel/, ['scene-heritage']],
  [/works|tender|procure|evaluation|sanction|contract/, ['scene-tenders', 'scene-stores']], [/store/, ['scene-stores']],
  [/helpdesk|grievance|devotee/, ['scene-grievances']], [/sanitation|clean/, ['scene-sanitation']], [/festival/, ['scene-festivals']],
  [/estate|lease/, ['scene-estate']], [/access|photo|roster|staff|hr\b/, ['scene-staffing']], [/inspect|jurisdiction/, ['ministry-inspections']],
  [/registry/, ['ministry-registry', 'temple-feature']], [/commissioner|secretariat|oversight|parishat/, ['scene-oversight', 'ministry-governance']],
  [/executive|administrator|committee|chair|trustee|sponsor|supervisor/, ['scene-governance', 'ministry-governance', 'scene-institutions']],
];
const sketchPool = ['scene-institutions', 'scene-amenities', 'module-1', 'module-2', 'module-3', 'module-4', 'module-5', 'module-6', 'ticket-2', 'ticket-5',
  'ticketing-2', 'ticketing-5', 'stay-1', 'temple-feature', 'overview-hero', 'ministry-registry', 'ministry-governance', 'scene-governance', 'scene-oversight',
  'scene-staffing', 'scene-grievances', 'scene-sanitation', 'scene-festivals', 'scene-estate', 'scene-stores', 'scene-tenders', 'scene-heritage'];
const roleGroups = document.querySelector('[data-role-groups]');
const roleSelected = document.querySelector('[data-role-selected]');
const roleFilter = document.querySelector('[data-role-filter]');
// Temple filter: narrows the cards to one temple's assignments (Ministry cards have no temple and are hidden while one is chosen). The
// choice is kept in the address (?temple=<code>) so a reload or a shared link keeps it. Presentation only: the request is unchanged.
const templeFilter = document.querySelector('[data-role-temple]');
const templeWrap = document.querySelector('[data-role-temple-wrap]');
const workspaceFilter = document.querySelector('[data-role-workspace]');
const clearFilters = document.querySelector('[data-role-reset]');
const roleSelect = document.querySelector('#assignment-form select');
function renderRoleCards(select, activeId) {
  const used = new Set(['temple-hero']);
  roleGroups.replaceChildren();
  const groups = select.querySelectorAll('optgroup').length ? [...select.querySelectorAll('optgroup')] : [select];
  const loose = [...select.children].filter(child => child.tagName === 'OPTION');
  const sets = groups.map(group => [group.label ?? '', [...group.querySelectorAll('option')]]);
  if (groups[0] !== select && loose.length) sets.push(['Other assignments', loose]);
  workspaceFilter.replaceChildren(new Option('All workspaces', ''), ...sets.map(([label]) => new Option(label, label)));
  workspaceFilter.closest('label').hidden = sets.length < 2;
  for (const [label, options] of sets) {
    const block = document.createElement('section');
    block.className = 'role-group';
    block.setAttribute('aria-label', label || 'Assignments');
    if (label) { const h = document.createElement('h3'); h.textContent = label; block.append(h); }
    const grid = document.createElement('div');
    grid.className = 'role-grid';
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', label || 'Assignments');
    for (const option of options) {
      const [roleLabel, ...rest] = option.textContent.split(' · ');
      const plain = option.dataset.roleName ? [option.dataset.placeName, option.dataset.station].filter(Boolean).join(' · ') : '';
      const twin = plain && options.some(other => other !== option && other.dataset.roleName === option.dataset.roleName &&
        [other.dataset.placeName, other.dataset.station].filter(Boolean).join(' · ') === plain);
      const card = document.createElement('label');
      card.className = 'role-card';
      card.dataset.initials = roleLabel.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
      card.dataset.filter = (label + ' ' + option.textContent).toLowerCase();
      if (option.value === activeId) card.dataset.current = 'true';
      card.dataset.temple = option.dataset.temple ?? '';
      const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'assignment-card', value: option.value, className: 'sr-only' });
      radio.addEventListener('change', () => { select.value = option.value; select.dispatchEvent(new Event('change')); });
      card.dataset.role = option.value.split('@')[0] + ' ' + roleLabel.toLowerCase();
      card.append(radio);
      const name = Object.assign(document.createElement('span'), { className: 'role-name', textContent: roleLabel });
      const place = Object.assign(document.createElement('span'), { className: 'role-place', textContent: plain ? option.dataset.placeName : rest[0] ?? '' });
      const scope = Object.assign(document.createElement('span'), { className: 'role-scope', textContent: plain ? [option.dataset.station, twin ? option.dataset.codes : ''].filter(Boolean).join(' · ') : rest.slice(1).join(' · ') });
      card.append(name, place, scope);
      if (plain && option.dataset.codes) card.title = 'Details: ' + option.dataset.codes;
      if (option.value === activeId) card.append(Object.assign(document.createElement('span'), { className: 'current-role', textContent: 'Current assignment' }));
      grid.append(card);
    }
    block.append(grid);
    roleGroups.append(block);
  }
  // Sketches: first every card gets the first free sketch of its own subject, then the rest take free ones from the pool.
  const cards = [...roleGroups.querySelectorAll('.role-card')];
  const chosen = new Map();
  for (const card of cards) {
    const wanted = sketchFor.filter(([pattern]) => pattern.test(card.dataset.role)).flatMap(([, names]) => names);
    const name = wanted.find(candidate => !used.has(candidate));
    if (name) { used.add(name); chosen.set(card, name); }
  }
  for (const card of cards) {
    const name = chosen.get(card) ?? sketchPool.find(candidate => !used.has(candidate));
    if (name) used.add(name);
    if (name) card.querySelector('input').after(Object.assign(document.createElement('img'), { className: 'role-art', src: '/staff/art/' + name, alt: '', loading: 'lazy', decoding: 'async' }));
    else card.classList.add('no-art');
  }
  // One temple option per distinct temple, in the order the cards show them; the filter appears only when there is a choice to make.
  const temples = new Map();
  for (const option of select.options) if (option.dataset.temple && !temples.has(option.dataset.temple)) temples.set(option.dataset.temple, option.dataset.templeName);
  templeFilter.replaceChildren(new Option('All temples', ''), ...[...temples].map(([code, name]) => new Option(name, code)));
  select.value = activeId || '';
  roleGroups.classList.toggle('many-roles', cards.length > 12);
  const wanted = new URLSearchParams(location.search).get('temple') ?? '';
  templeFilter.value = temples.size > 1 && temples.has(wanted) ? wanted : '';
  roleFilter.closest('label').hidden = select.options.length < 7;
  document.querySelector('[data-role-tools]').hidden = select.options.length < 7 && temples.size < 2 && sets.length < 2;
  roleFilter.value = '';
  applyRoleFilters();
}
function applyRoleFilters() {
  const words = roleFilter.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const temple = templeFilter.value;
  const workspace = workspaceFilter.value;
  templeWrap.hidden = templeFilter.options.length < 3 || (!!workspace && workspace !== 'Temple workspace');
  const visible = [];
  roleGroups.querySelectorAll('.role-group').forEach(group => {
    const inWorkspace = !workspace || group.getAttribute('aria-label') === workspace;
    let shown = 0;
    group.querySelectorAll('.role-card').forEach(card => {
      const hit = inWorkspace && (!temple || card.dataset.temple === temple) && words.every(word => card.dataset.filter.includes(word));
      const radio = card.querySelector('input');
      card.hidden = !hit;
      radio.disabled = !hit;
      if (hit) { visible.push(radio.value); shown++; }
    });
    group.hidden = shown === 0;
  });
  const total = roleSelect.options.length;
  document.querySelector('[data-role-count]').textContent = visible.length === total ? total + ' jobs' : visible.length + ' of ' + total + ' jobs shown';
  document.querySelector('[data-role-empty]').hidden = visible.length > 0;
  clearFilters.hidden = !(temple || workspace || words.length);
  // The form posts the native select. Never leave an invisible role selected.
  if (!visible.includes(roleSelect.value)) roleSelect.value = visible.length === 1 ? visible[0] : '';
  syncRoleCards(roleSelect);
}
function syncRoleCards(select) {
  const option = select.selectedOptions[0];
  roleGroups.querySelectorAll('.role-card').forEach(card => {
    const radio = card.querySelector('input');
    radio.checked = !!option && radio.value === option.value;
    card.classList.toggle('selected', radio.checked);
  });
  roleSelected.replaceChildren();
  if (option && option.dataset.roleName) roleSelected.append('You will work as ', Object.assign(document.createElement('strong'), { textContent: option.dataset.roleName }),
    ' at ' + [option.dataset.placeName, option.dataset.station].filter(Boolean).join(', ') + '.');
  else if (option) roleSelected.append(Object.assign(document.createElement('strong'), { textContent: option.textContent }));
  else roleSelected.textContent = 'Tap the job you are doing today.';
  const button = document.querySelector('#assignment-form button');
  button.disabled = !option;
  button.textContent = 'Open workspace';
}
roleSelect.addEventListener('change', () => syncRoleCards(roleSelect));
roleFilter.addEventListener('input', applyRoleFilters);
workspaceFilter.addEventListener('change', () => {
  if (workspaceFilter.value && workspaceFilter.value !== 'Temple workspace') templeFilter.value = '';
  updateFilters();
});
clearFilters.addEventListener('click', () => {
  roleFilter.value = workspaceFilter.value = templeFilter.value = '';
  updateFilters();
  if (!roleFilter.closest('label').hidden) roleFilter.focus();
  else if (!workspaceFilter.closest('label').hidden) workspaceFilter.focus();
  else templeFilter.focus();
});
templeFilter.addEventListener('change', updateFilters);
function updateFilters() {
  const url = new URL(location.href);
  if (templeFilter.value) url.searchParams.set('temple', templeFilter.value); else url.searchParams.delete('temple');
  history.replaceState(history.state, '', url.pathname + url.search.replace(/=(?=&|$)/g, '') + url.hash);
  applyRoleFilters();
}
// Enter on a card continues, like the select did.
roleGroups.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches('input[type=radio]')) { event.preventDefault();
    roleSelect.value = event.target.value;
    syncRoleCards(roleSelect);
    assignmentForm.requestSubmit(); }
});

function action(target, event, run, errorMessage) {
  target.addEventListener(event, async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const controls = target.matches('form') ? [...target.querySelectorAll('button')] : [target];
    for (const button of controls) button.disabled = true;
    try { await run(); } catch (error) {
      // Opened at an address the portal does not serve (e.g. 127.0.0.1 or another port): say where to open it.
      status.textContent = error?.code === 'origin_denied' && typeof error.expectedOrigin === 'string' && /^https?:\/\/[^/\s]+$/.test(error.expectedOrigin)
        ? `This page was opened at ${location.origin}, but this server only accepts sign-in from ${error.expectedOrigin}. Open ${error.expectedOrigin}/staff/sign-in and try again.`
        : (error?.code === 'no_active_assignment' || target === devForm ? devErrors[error?.code] : '') || errorMessage;
    }
    finally {
      busy = false;
      for (const button of controls) button.disabled = target === assignmentForm && !roleSelect.value;
    }
  });
}

function showPhoto({captureUrl}) {
  const url = new URL(captureUrl);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid camera link');
  direction = url.origin === location.origin && url.pathname === '/staff/sign-in' &&
    /^#camera-(left|right)$/.test(url.hash) ? url.hash.slice(8) : '';
  document.querySelector('#local-camera').hidden = !direction;
  document.querySelector('#external-camera').hidden = !!direction;
  stopCamera();
  frame.hidden = false;
  frame.textContent = 'Start camera';
  instruction.textContent = 'Allow camera access, then look directly at the camera.';
  document.querySelector('#capture').href = url.href;
  stage(photo, 'First step verified. Complete the photo check to continue.');
}

function openWorkspace(profile, choose = false) {
  if (profile.active && !choose) {
    if (profile.active.workspace === 'ministry') location.assign('/ministry');
    else if (profile.active.workspace === 'temple') {
      const a = profile.active;
      const target = a.role === 'cashier' && a.permissions?.includes('ticket.issue') ? '/temple/counter/work'
        : '/temple';
      location.assign(target);
    }
    else throw new Error('Unknown workspace');
    return;
  }
  // A previously issued session may have lost its last assignment.
  if (!profile.assignments?.length) {
    stage(firstFactor, devErrors.no_active_assignment);
    document.querySelector('#logout').hidden = false;
    return;
  }
  // Grouped by workspace; temples show their registry display name next to the code when the server knows it.
  const select = document.querySelector('#assignment-form select');
  select.replaceChildren();
  const roleName = role => role.replace(/[._-]/g, ' ').replace(/^./, c => c.toUpperCase());
  // OM-1: someone whose jobs are joined chooses only between places (or counters), never between jobs at one place.
  const choices = profile.joined && profile.places?.length ? profile.assignments.filter(a => profile.places.some(p => p.id === a.id)) : profile.assignments;
  for (const workspace of ['temple', 'ministry']) {
    const items = choices.filter(item => item.workspace === workspace);
    if (!items.length) continue;
    const group = document.createElement('optgroup');
    group.label = workspace === 'temple' ? 'Temple workspace' : 'Ministry oversight';
    for (const item of items) {
      const place = item.displayName && item.displayName !== item.institution ? `${item.displayName} (${item.institution})` : item.institution;
      const label = [(item.label || roleName(item.role)), place, item.jurisdiction, item.station, item.shift, item.caseId, item.workOrderId].filter(Boolean).join(' · ');
      const option = new Option(label, item.id);
      // Plain words for the card: the role and the temple's name. Codes (temple id, district, case, work order) stay on the option, which
      // is what the form posts, and show on the card only when two cards would otherwise read the same.
      const ministry = workspace === 'ministry';
      Object.assign(option.dataset, { roleName: (item.label || roleName(item.role)), placeName: ministry ? 'Ministry (HRI&CE)' : item.displayName || item.institution,
        station: ministry ? (item.jurisdiction ? 'District ' + item.jurisdiction : 'All districts') : item.station ? 'Counter or gate ' + item.station : '', codes: [item.displayName && item.displayName !== item.institution ? item.institution : '', item.jurisdiction, item.shift, item.caseId, item.workOrderId].filter(Boolean).join(' · ') });
      if (workspace === 'temple') Object.assign(option.dataset, { temple: item.institution, templeName: place });
      group.append(option);
    }
    select.append(group);
  }
  for (const item of profile.assignments.filter(item => !['temple', 'ministry'].includes(item.workspace))) select.add(new Option([(item.label || roleName(item.role)), item.institution].join(' · '), item.id));
  const native = select.closest('label');
  native.setAttribute('aria-hidden', 'true');
  select.tabIndex = -1;
  renderRoleCards(select, profile.active?.id);
  stage(assignment, select.options.length === 1 ? 'This is the job you are approved for. Open it to start work.'
    : 'You are approved for ' + select.options.length + ' jobs. Pick the one you are doing now; you can switch later from My assignment.');
}

const password = document.querySelector('#password-form');
action(password, 'submit', async () => {
  const data = Object.fromEntries(new FormData(password));
  password.reset();
  showPhoto(await request('/v1/password', data));
}, 'Sign-in failed. Check your details and try again.');

const otpSend = document.querySelector('#otp-send');
action(otpSend, 'submit', async () => {
  const data = Object.fromEntries([...new FormData(otpSend)].filter(([, value]) => String(value).trim() !== ''));
  if (Boolean(data.login) === Boolean(data.phone)) throw new Error('Enter either your staff ID or your registered phone');
  const result = await request('/v1/otp/request', data);
  challengeId = result.id;
  otpForm.reset();
  demoCode.textContent = 'If the details match an account, a code has been sent to its registered phone.';
  otpForm.hidden = false;
}, 'The code could not be requested. Check your details and try again.');

const devForm = document.querySelector('#dev-form');
const devErrors = {
  no_active_assignment: 'No active role yet. Ask the Access Administrator to check approvals and assignment dates.',
  first_factor_rejected: 'Check the test username and password. New staff need their temporary password.',
  password_required: 'Enter the temporary password that came with your staff account.',
  development_operator_required: 'Development login is limited to test accounts.',
  retry_later: 'Too many sign-in attempts. Wait a few minutes and try again.',
};
action(devForm, 'submit', async () => {
  const data = Object.fromEntries(new FormData(devForm));
  data.login = data.login.trim().toLowerCase();
  devForm.elements.namedItem('password').value = '';
  await request('/v1/dev/sign-in', data);
  devForm.reset();
  openWorkspace(await request('/v1/session'));
}, 'Development sign-in failed.');

const otpRequest = document.querySelector('#otp-request');
action(otpRequest, 'submit', async () => {
  const result = await request('/v1/otp/request', Object.fromEntries(new FormData(otpRequest)));
  challengeId = result.id;
  otpForm.reset();
  demoCode.textContent = result.demoCode ? 'Demo code: ' + result.demoCode : 'No demo account found for that number.';
  otpForm.hidden = !result.demoCode;
}, 'The demo code could not be requested.');

action(otpForm, 'submit', async () => {
  const data = {id: challengeId, code: new FormData(otpForm).get('code')};
  const result = await request('/v1/otp/verify', data);
  otpForm.reset();
  demoCode.textContent = '';
  otpForm.hidden = true;
  challengeId = '';
  showPhoto(result);
}, 'The code was rejected. Try again or request a new code.');

action(document.querySelector('#finish-photo'), 'click', async () => {
  await request('/v1/photo/complete', {});
  openWorkspace(await request('/v1/session'));
}, 'Photo verification could not be completed. Start over to try again.');

const assignmentForm = document.querySelector('#assignment-form');
action(frame, 'click', async () => {
  if (!stream) {
    stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user', width: 640, height: 480}, audio: false});
    preview.srcObject = stream;
    try { await preview.play(); } catch (error) { stopCamera(); throw error; }
    frame.textContent = 'Capture front view';
    return;
  }
  if (!preview.videoWidth) throw new Error('Camera unavailable');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 640 / Math.max(preview.videoWidth, preview.videoHeight));
  canvas.width = Math.round(preview.videoWidth * scale);
  canvas.height = Math.round(preview.videoHeight * scale);
  canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
  const image = canvas.toDataURL('image/jpeg', 0.78).split(',')[1];
  if (!center) {
    center = image;
    instruction.textContent = 'Turn your head slightly to your ' + direction + ' and hold still.';
    frame.textContent = 'Verify my photo';
    return;
  }
  const frames = [center, image];
  stopCamera();
  frame.hidden = true;
  instruction.textContent = 'Checking your photos…';
  try {
    await request('/v1/photo/complete', {frames});
    openWorkspace(await request('/v1/session'));
  } finally { instruction.textContent = ''; }
}, 'Camera verification did not finish. Check camera access and start over.');

action(assignmentForm, 'submit', async () => {
  const selected = roleGroups.querySelector('.role-card:not([hidden]) input:checked:not(:disabled)');
  if (!selected || selected.value !== roleSelect.value) { applyRoleFilters(); return; }
  openWorkspace(await request('/v1/assignment', Object.fromEntries(new FormData(assignmentForm))));
}, 'This assignment could not be opened.');

action(restart, 'click', async () => {
  stopCamera();
  await request('/v1/sign-out', {});
  document.querySelector('#logout').hidden = true;
  stage(firstFactor, 'Sign in to verify your identity and open your workspace.');
}, 'Could not reset sign-in. Try again.');

request('/v1/staff-config').then(config => {
  document.querySelector('#demo-options').hidden = !config.demoOtp;
  document.querySelector('#otp-options').hidden = !config.otp || config.demoOtp;
  if (config.lotusUsernameLogin) {
    const password = devForm.elements.namedItem('password');
    const login = devForm.elements.namedItem('login');
    const update = () => {
      const name = login.value.trim().toLowerCase();
      password.required = name !== 'tester' && !/^syn-[a-z0-9-]+$/.test(name);
    };
    login.addEventListener('input', update);
    login.addEventListener('change', update);
    devForm.addEventListener('reset', () => queueMicrotask(update));
    update();
    const hint = document.createElement('p');
    hint.id = 'test-password-hint';
    hint.textContent = 'Created in Staff and roster? Enter your temporary password, even for a syn- username. Only preconfigured test accounts can leave this blank.';
    password.setAttribute('aria-describedby', hint.id);
    password.closest('label').after(hint);
  }
  document.querySelector('#dev-options').hidden = !config.devShortcut;
}).catch(() => {});
// Sign out from any workspace (sidebar and top bar link to ?signout).
if (location.search === '?signout') {
  request('/v1/sign-out', {}).catch(() => {}).finally(() => location.replace('/staff/sign-in'));
} else {
  request('/v1/session').then(profile => {
    document.querySelector('#logout').hidden = false;
    openWorkspace(profile, new URLSearchParams(location.search).has('manage'));
  }).catch(() => {});
}

action(document.querySelector('#logout'), 'click', async () => { await request('/v1/sign-out', {}); location.replace('/staff/sign-in'); }, 'Sign-out failed. Try again.');
