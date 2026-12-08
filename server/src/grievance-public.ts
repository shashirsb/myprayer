// Module 10 public page: a temple's devotee help and complaint page, in Kannada (default) or English. It offers the complaint form and the
// private status check (reference AND access code). It carries no case data: the script posts to the public endpoints and shows only what
// they return. The Kannada wording is an engineering draft awaiting departmental language review (GR-8).
import { escapeHtml as e } from './drawer.ts';
import type { Grievances } from './grievances.ts';
import type { Lang } from './grievance-policy.ts';
import { grievancePolicy } from './grievance-policy.ts';

const strings = {
  en: {
    title: 'Devotee help and complaints', switchTo: 'ಕನ್ನಡ', switchLang: 'kn',
    intro: 'Tell the temple about a problem with its services. You will receive a reference and a private access code; with both you can check the status and read the temple\'s answer here.',
    demo: 'Pilot version: the categories and response times are demo defaults awaiting departmental confirmation. The Kannada wording is a draft.',
    closed: 'Online complaints are not open at this temple right now. Please contact the temple help desk.',
    submitHead: 'Make a complaint', category: 'What is it about?', description: 'Your complaint (in Kannada or English)', name: 'Your name (optional)',
    contactKind: 'Reply to (optional)', none: 'No contact: I will check here with the reference and code', phone: 'Mobile number', email: 'E-mail',
    contact: 'Mobile number or e-mail (optional)', consent: 'I agree that my name and contact are used only to answer this complaint.',
    privacy: 'Give only what is needed. Do not write Aadhaar or other identity numbers.', submit: 'Submit complaint',
    received: 'Your complaint has been received.', reference: 'Reference', accessCode: 'Access code', keep: 'Write both down now. The access code is not shown again.',
    dueBy: 'First answer due by', statusHead: 'Check your complaint', check: 'Check status',
    statusLabels: { received: 'Received', in_progress: 'Being looked into', responded: 'Answered', resolved: 'Resolved' },
    status: 'Status', receivedOn: 'Received on', answer: 'Answer from the temple', resolution: 'Resolution', noAnswer: 'Not answered yet.',
    errors: { not_found: 'No complaint matches that reference and access code.', status_check_locked: 'Too many wrong attempts. Try again after 15 minutes.',
      description_required: `Write the complaint in at least ${grievancePolicy.text.minimum} characters.`, invalid_contact: 'Give a valid 10-digit mobile number or e-mail address.',
      contact_consent_required: 'Tick the consent box when you give a name or contact.', invalid_name: 'Check the name.', grievances_module_not_active: 'Online complaints are not open at this temple right now.',
      generic: 'It could not be sent. Please try again.' },
  },
  kn: {
    title: 'ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು', switchTo: 'English', switchLang: 'en',
    intro: 'ದೇವಸ್ಥಾನದ ಸೇವೆಗಳ ಬಗ್ಗೆ ನಿಮ್ಮ ದೂರು ಅಥವಾ ಸಮಸ್ಯೆಯನ್ನು ಇಲ್ಲಿ ತಿಳಿಸಿ. ನಿಮಗೆ ಒಂದು ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಖಾಸಗಿ ಪ್ರವೇಶ ಸಂಕೇತ ಸಿಗುತ್ತದೆ; ಇವೆರಡನ್ನೂ ಬಳಸಿ ದೂರಿನ ಸ್ಥಿತಿ ಮತ್ತು ದೇವಸ್ಥಾನದ ಉತ್ತರವನ್ನು ಇಲ್ಲಿ ನೋಡಬಹುದು.',
    demo: 'ಪ್ರಾಯೋಗಿಕ ಆವೃತ್ತಿ: ವಿಷಯಗಳು ಮತ್ತು ಉತ್ತರದ ಗಡುವುಗಳು ಇಲಾಖೆಯ ದೃಢೀಕರಣಕ್ಕೆ ಕಾಯುತ್ತಿರುವ ಡೆಮೊ ಮೌಲ್ಯಗಳು. ಕನ್ನಡ ಪಠ್ಯ ಕರಡು ರೂಪದಲ್ಲಿದೆ.',
    closed: 'ಈ ದೇವಸ್ಥಾನದಲ್ಲಿ ಆನ್‌ಲೈನ್ ದೂರು ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ದೇವಸ್ಥಾನದ ಸಹಾಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    submitHead: 'ದೂರು ನೀಡಿ', category: 'ದೂರಿನ ವಿಷಯ', description: 'ನಿಮ್ಮ ದೂರು (ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ)', name: 'ನಿಮ್ಮ ಹೆಸರು (ಐಚ್ಛಿಕ)',
    contactKind: 'ಉತ್ತರ ಪಡೆಯಲು (ಐಚ್ಛಿಕ)', none: 'ಬೇಡ: ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಸಂಕೇತದಿಂದ ನಾನೇ ಇಲ್ಲಿ ನೋಡುತ್ತೇನೆ', phone: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', email: 'ಇ-ಮೇಲ್',
    contact: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇ-ಮೇಲ್ (ಐಚ್ಛಿಕ)', consent: 'ನನ್ನ ಹೆಸರು ಮತ್ತು ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಈ ದೂರಿಗೆ ಉತ್ತರಿಸಲು ಮಾತ್ರ ಬಳಸಲು ನಾನು ಒಪ್ಪುತ್ತೇನೆ.',
    privacy: 'ಅಗತ್ಯವಿರುವಷ್ಟು ಮಾಹಿತಿ ಮಾತ್ರ ನೀಡಿ. ಆಧಾರ್ ಅಥವಾ ಇತರ ಗುರುತಿನ ಸಂಖ್ಯೆಗಳನ್ನು ಬರೆಯಬೇಡಿ.', submit: 'ದೂರು ಸಲ್ಲಿಸಿ',
    received: 'ನಿಮ್ಮ ದೂರು ಸ್ವೀಕರಿಸಲಾಗಿದೆ.', reference: 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ', accessCode: 'ಪ್ರವೇಶ ಸಂಕೇತ', keep: 'ಇವೆರಡನ್ನೂ ಈಗಲೇ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ. ಪ್ರವೇಶ ಸಂಕೇತವನ್ನು ಮತ್ತೆ ತೋರಿಸಲಾಗುವುದಿಲ್ಲ.',
    dueBy: 'ಮೊದಲ ಉತ್ತರದ ಗಡುವು', statusHead: 'ನಿಮ್ಮ ದೂರಿನ ಸ್ಥಿತಿ ನೋಡಿ', check: 'ಸ್ಥಿತಿ ನೋಡಿ',
    statusLabels: { received: 'ಸ್ವೀಕರಿಸಲಾಗಿದೆ', in_progress: 'ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ', responded: 'ಉತ್ತರಿಸಲಾಗಿದೆ', resolved: 'ಪರಿಹರಿಸಲಾಗಿದೆ' },
    status: 'ಸ್ಥಿತಿ', receivedOn: 'ಸ್ವೀಕರಿಸಿದ ದಿನಾಂಕ', answer: 'ದೇವಸ್ಥಾನದ ಉತ್ತರ', resolution: 'ಪರಿಹಾರ', noAnswer: 'ಇನ್ನೂ ಉತ್ತರಿಸಿಲ್ಲ.',
    errors: { not_found: 'ಈ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಪ್ರವೇಶ ಸಂಕೇತಕ್ಕೆ ಹೊಂದುವ ದೂರು ಕಂಡುಬಂದಿಲ್ಲ.', status_check_locked: 'ಹಲವು ತಪ್ಪು ಪ್ರಯತ್ನಗಳು. 15 ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      description_required: `ದೂರನ್ನು ಕನಿಷ್ಠ ${grievancePolicy.text.minimum} ಅಕ್ಷರಗಳಲ್ಲಿ ಬರೆಯಿರಿ.`, invalid_contact: 'ಸರಿಯಾದ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಇ-ಮೇಲ್ ವಿಳಾಸ ನೀಡಿ.',
      contact_consent_required: 'ಹೆಸರು ಅಥವಾ ಸಂಪರ್ಕ ನೀಡಿದರೆ ಒಪ್ಪಿಗೆಯನ್ನು ಗುರುತು ಮಾಡಿ.', invalid_name: 'ಹೆಸರನ್ನು ಪರಿಶೀಲಿಸಿ.', grievances_module_not_active: 'ಈ ದೇವಸ್ಥಾನದಲ್ಲಿ ಆನ್‌ಲೈನ್ ದೂರು ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ.',
      generic: 'ಸಲ್ಲಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' },
  },
};

export const publicCsp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export async function grievancePublicPage(g: Grievances, code: string, langParam: string | null) {
  const view = await g.publicPage(code);
  if (!view) return null;
  const lang: Lang = langParam === 'en' ? 'en' : 'kn';
  const s = strings[lang];
  const base = '/temples/' + encodeURIComponent(view.temple.registryCode) + '/grievances';
  const label = (name: string, text: string, field: string) => `<label for="${name}">${e(text)}</label>${field}`;
  const categories = view.categories.map(([id, en, kn]) => `<option value="${e(id)}">${e(lang === 'kn' ? kn : en)}</option>`).join('');
  const submit = view.open ? `<form id="grievance-form" data-public-grievance action="/v1/public/temples/${e(encodeURIComponent(view.temple.registryCode))}/grievances" method="post" novalidate>
      <input type="hidden" name="language" value="${lang}"><input type="hidden" name="requestKey" value="">
      ${label('category', s.category, `<select id="category" name="category" required>${categories}</select>`)}
      ${label('description', s.description, `<textarea id="description" name="description" rows="6" required minlength="${grievancePolicy.text.minimum}" maxlength="${grievancePolicy.text.maximum}" lang="${lang}"></textarea>`)}
      ${label('name', s.name, `<input id="name" name="name" maxlength="${grievancePolicy.name.maximum}" autocomplete="name">`)}
      ${label('contactKind', s.contactKind, `<select id="contactKind" name="contactKind"><option value="none">${e(s.none)}</option><option value="phone">${e(s.phone)}</option><option value="email">${e(s.email)}</option></select>`)}
      ${label('contact', s.contact, '<input id="contact" name="contact" maxlength="120" autocomplete="off" spellcheck="false">')}
      <p class="check"><input type="checkbox" id="consent" name="consent" value="yes"> <label for="consent">${e(s.consent)}</label></p>
      <p class="hint">${e(s.privacy)}</p>
      <button type="submit">${e(s.submit)}</button><p role="alert" data-error></p>
    </form><div data-result hidden aria-live="polite"></div>` : `<p class="note" data-closed>${e(s.closed)}</p>`;
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(s.title)} · ${e(view.temple.name)}</title><link rel="stylesheet" href="/public/grievance.css"></head>
<body><header><p class="temple">${e(view.temple.name)}</p><h1>${e(s.title)}</h1><a class="lang" href="${e(base)}?lang=${s.switchLang}" lang="${s.switchLang}" data-switch-lang="${s.switchLang}">${e(s.switchTo)}</a></header>
<main><p>${e(s.intro)}</p><p class="note" data-demo-note>${e(s.demo)}</p>
<section aria-labelledby="submit-head"><h2 id="submit-head">${e(s.submitHead)}</h2>${submit}</section>
<section aria-labelledby="status-head"><h2 id="status-head">${e(s.statusHead)}</h2>
<form id="status-form" data-public-status action="/v1/public/temples/${e(encodeURIComponent(view.temple.registryCode))}/grievances/status" method="post" novalidate>
${label('reference', s.reference, `<input id="reference" name="reference" required maxlength="60" autocomplete="off" spellcheck="false" placeholder="${e(view.temple.registryCode)}/GRV/000001">`)}
${label('accessCode', s.accessCode, '<input id="accessCode" name="accessCode" required maxlength="20" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX">')}
<button type="submit">${e(s.check)}</button><p role="alert" data-error></p></form><div data-status-result hidden aria-live="polite"></div></section></main>
<script type="application/json" id="grievance-strings">${JSON.stringify({ ...s, lang, categories: Object.fromEntries(view.categories.map(([id, en, kn]) => [id, lang === 'kn' ? kn : en])) }).replaceAll('<', '\\u003c')}</script>
<script src="/public/grievance.js"></script></body></html>`;
  return html;
}
