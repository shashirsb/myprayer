// Public cleanliness report page (Phase 10): QR-linked, mobile first, English or Kannada, no sign-in. It carries no data except the temple's public areas; the
// script posts to the public endpoints and shows only what they return. The Kannada wording is an engineering draft awaiting departmental language review (DD-301).
import { escapeHtml as e } from './drawer.ts';
import { reportCategoryLabels } from './sanitation-policy.ts';

export const reportCategoryKn: Record<string, string> = { dirty: 'ಕೊಳಕು ಅಥವಾ ಕಸ', smell: 'ದುರ್ವಾಸನೆ', 'no-water': 'ನೀರಿಲ್ಲ ಅಥವಾ ನಲ್ಲಿ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ',
  blocked: 'ಚರಂಡಿ ಅಥವಾ ಶೌಚಾಲಯ ಕಟ್ಟಿಕೊಂಡಿದೆ ಅಥವಾ ಉಕ್ಕಿ ಹರಿಯುತ್ತಿದೆ', bins: 'ಕಸದ ಬುಟ್ಟಿ ತುಂಬಿದೆ ಅಥವಾ ಇಲ್ಲ', pests: 'ಕೀಟ ಅಥವಾ ಇಲಿ ಕಂಡುಬಂದಿದೆ', other: 'ಬೇರೆ ಸಮಸ್ಯೆ' };
const strings = {
  en: { title: 'Report an unclean area', switchTo: 'ಕನ್ನಡ', switchLang: 'kn', intro: 'Tell the temple about a dirty or unsafe public area. You do not need to sign in or give your name.',
    area: 'Which place?', choose: 'Choose a place', category: 'What is the problem?', description: 'Anything to add (optional)', photo: 'Photo (optional, JPEG or PNG, up to 250 KB)',
    submit: 'Send report', received: 'Thank you. The temple has your report.', reference: 'Reference', accessCode: 'Access code', keep: 'Write both down now. The access code is not shown again. With both you can check what happened.',
    joined: 'Others reported this place too. One inspection covers all of them.', statusHead: 'Check a report', check: 'Check status', status: 'Status', place: 'Place', receivedOn: 'Received on',
    statusLabels: { received: 'Received', inspection: 'Waiting for or under inspection', closed: 'Inspected and closed' },
    closed: 'Cleanliness reports are not open at this temple right now. Please tell the temple office.', privacy: 'Do not write names, phone numbers or other personal details.',
    errors: { area_required: 'Choose the place.', category_required: 'Choose the problem.', description_too_long: 'Please keep the note short.', too_many_reports: 'Too many reports from here in the last hour. Please try later or tell the temple office.',
      duplicate_report: 'You already reported this. The temple is looking into it.', status_check_locked: 'Too many wrong attempts. Try again later.', not_found: 'No report matches that reference and access code.',
      photo_type_not_allowed: 'Only JPEG or PNG photos.', photo_too_large: 'The photo is too large.', area_not_found: 'That place is not available.', sanitation_module_not_active: 'Reports are not open at this temple right now.',
      generic: 'It could not be sent. Please try again.' }, demo: 'Pilot version: categories and limits are provisional and the Kannada wording is a draft.' },
  kn: { title: 'ಅಶುಚಿ ಸ್ಥಳದ ಬಗ್ಗೆ ತಿಳಿಸಿ', switchTo: 'English', switchLang: 'en', intro: 'ದೇವಸ್ಥಾನದ ಸಾರ್ವಜನಿಕ ಸ್ಥಳದಲ್ಲಿ ಕೊಳಕು ಅಥವಾ ಅಪಾಯವಿದ್ದರೆ ತಿಳಿಸಿ. ಸೈನ್ ಇನ್ ಅಥವಾ ಹೆಸರು ಬೇಡ.',
    area: 'ಯಾವ ಸ್ಥಳ?', choose: 'ಸ್ಥಳವನ್ನು ಆರಿಸಿ', category: 'ಸಮಸ್ಯೆ ಏನು?', description: 'ಬೇರೆ ಏನಾದರೂ ಹೇಳಲು ಇದ್ದರೆ (ಐಚ್ಛಿಕ)', photo: 'ಫೋಟೋ (ಐಚ್ಛಿಕ, JPEG ಅಥವಾ PNG, 250 KB ವರೆಗೆ)',
    submit: 'ವರದಿ ಕಳುಹಿಸಿ', received: 'ಧನ್ಯವಾದ. ದೇವಸ್ಥಾನಕ್ಕೆ ನಿಮ್ಮ ವರದಿ ತಲುಪಿದೆ.', reference: 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ', accessCode: 'ಪ್ರವೇಶ ಸಂಕೇತ',
    keep: 'ಎರಡನ್ನೂ ಈಗಲೇ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ. ಪ್ರವೇಶ ಸಂಕೇತ ಮತ್ತೆ ತೋರಿಸುವುದಿಲ್ಲ. ಎರಡರಿಂದಲೂ ಸ್ಥಿತಿ ನೋಡಬಹುದು.', joined: 'ಇತರರೂ ಈ ಸ್ಥಳದ ಬಗ್ಗೆ ತಿಳಿಸಿದ್ದಾರೆ. ಒಂದೇ ಪರಿಶೀಲನೆ ಎಲ್ಲವನ್ನೂ ಒಳಗೊಳ್ಳುತ್ತದೆ.',
    statusHead: 'ವರದಿಯ ಸ್ಥಿತಿ ನೋಡಿ', check: 'ಸ್ಥಿತಿ ನೋಡಿ', status: 'ಸ್ಥಿತಿ', place: 'ಸ್ಥಳ', receivedOn: 'ಸ್ವೀಕರಿಸಿದ ದಿನ',
    statusLabels: { received: 'ಸ್ವೀಕರಿಸಲಾಗಿದೆ', inspection: 'ಪರಿಶೀಲನೆಗೆ ಕಾಯುತ್ತಿದೆ ಅಥವಾ ನಡೆಯುತ್ತಿದೆ', closed: 'ಪರಿಶೀಲಿಸಿ ಮುಕ್ತಾಯಗೊಂಡಿದೆ' },
    closed: 'ಈ ದೇವಸ್ಥಾನದಲ್ಲಿ ಸ್ವಚ್ಛತಾ ವರದಿಗಳು ಈಗ ತೆರೆದಿಲ್ಲ. ದಯವಿಟ್ಟು ದೇವಸ್ಥಾನ ಕಚೇರಿಗೆ ತಿಳಿಸಿ.', privacy: 'ಹೆಸರು, ಫೋನ್ ಸಂಖ್ಯೆ ಅಥವಾ ವೈಯಕ್ತಿಕ ವಿವರಗಳನ್ನು ಬರೆಯಬೇಡಿ.',
    errors: { area_required: 'ಸ್ಥಳವನ್ನು ಆರಿಸಿ.', category_required: 'ಸಮಸ್ಯೆಯನ್ನು ಆರಿಸಿ.', description_too_long: 'ದಯವಿಟ್ಟು ಟಿಪ್ಪಣಿ ಚಿಕ್ಕದಾಗಿರಲಿ.', too_many_reports: 'ಕಳೆದ ಒಂದು ಗಂಟೆಯಲ್ಲಿ ಇಲ್ಲಿಂದ ಹಲವು ವರದಿಗಳು ಬಂದಿವೆ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ದೇವಸ್ಥಾನ ಕಚೇರಿಗೆ ತಿಳಿಸಿ.',
      duplicate_report: 'ನೀವು ಇದನ್ನು ಈಗಾಗಲೇ ತಿಳಿಸಿದ್ದೀರಿ. ದೇವಸ್ಥಾನ ಪರಿಶೀಲಿಸುತ್ತಿದೆ.', status_check_locked: 'ತಪ್ಪು ಪ್ರಯತ್ನಗಳು ಹೆಚ್ಚಾಗಿವೆ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.', not_found: 'ಆ ಉಲ್ಲೇಖ ಮತ್ತು ಸಂಕೇತಕ್ಕೆ ಹೊಂದುವ ವರದಿ ಇಲ್ಲ.',
      photo_type_not_allowed: 'JPEG ಅಥವಾ PNG ಫೋಟೋ ಮಾತ್ರ.', photo_too_large: 'ಫೋಟೋ ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ.', area_not_found: 'ಆ ಸ್ಥಳ ಲಭ್ಯವಿಲ್ಲ.', sanitation_module_not_active: 'ಈಗ ಈ ದೇವಸ್ಥಾನದಲ್ಲಿ ವರದಿಗಳು ತೆರೆದಿಲ್ಲ.',
      generic: 'ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' }, demo: 'ಪ್ರಾಯೋಗಿಕ ಆವೃತ್ತಿ: ವರ್ಗಗಳು ಮತ್ತು ಮಿತಿಗಳು ತಾತ್ಕಾಲಿಕ; ಕನ್ನಡ ಪದಗಳು ಕರಡು.' },
};
export type CleanlinessView = { temple: { code: string; name: string }; open: boolean; areas: { id: string; name: string; category: string; location?: string }[] };
export function cleanlinessPage(view: CleanlinessView, langIn: string | null): string {
  const lang = langIn === 'kn' ? 'kn' : 'en', s = strings[lang];
  const cats = reportCategoryLabels.map(([k, en]) => [k, lang === 'kn' ? reportCategoryKn[k] ?? en : en] as const);
  const base = `/v1/public/temples/${encodeURIComponent(view.temple.code)}/cleanliness`;
  const label = (id: string, text: string, field: string) => `<label for="${id}">${e(text)}</label>${field}`;
  const form = view.open ? `<form id="report-form" action="${base}/report" novalidate>
    ${label('area', s.area, `<select id="area" name="area" required><option value="">${e(s.choose)}</option>${view.areas.map(a => `<option value="${e(a.id)}">${e(a.name)}${a.location ? ' (' + e(a.location) + ')' : ''}</option>`).join('')}</select>`)}
    ${label('category', s.category, `<select id="category" name="category" required><option value="">${e(s.choose)}</option>${cats.map(([k, t]) => `<option value="${e(k)}">${e(t)}</option>`).join('')}</select>`)}
    ${label('description', s.description, '<textarea id="description" name="description" rows="3" maxlength="300"></textarea>')}
    ${label('photo', s.photo, '<input id="photo" name="photo" type="file" accept="image/jpeg,image/png">')}
    <p class="hint">${e(s.privacy)}</p><button type="submit">${e(s.submit)}</button><p role="alert" id="report-error" data-error></p></form><div data-result role="status" tabindex="-1"></div>`
    : `<p class="note" data-closed>${e(s.closed)}</p>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(s.title)} · ${e(view.temple.name)}</title><link rel="stylesheet" href="/public/grievance.css"></head>
<body class="public-help"><a class="public-skip" href="#service-content">${lang === 'kn' ? 'ಮುಖ್ಯ ವಿಷಯಕ್ಕೆ ಹೋಗಿ' : 'Skip to content'}</a><header><p class="temple">${e(view.temple.name)}</p><h1>${e(s.title)}</h1>
<a class="public-lang" lang="${s.switchLang}" href="?lang=${s.switchLang}">${e(s.switchTo)}</a></header>
<main id="service-content" tabindex="-1"><p class="public-lead">${e(s.intro)}</p>
<section aria-labelledby="report-head"><h2 id="report-head" tabindex="-1">${e(s.title)}</h2>${form}</section>
<section aria-labelledby="status-head"><h2 id="status-head" tabindex="-1">${e(s.statusHead)}</h2>
<form id="status-form" action="${base}/status" method="post" novalidate>
${label('reference', s.reference, `<input id="reference" name="reference" required maxlength="60" autocomplete="off" spellcheck="false" placeholder="${e(view.temple.code)}/CLR/000001">`)}
${label('accessCode', s.accessCode, '<input id="accessCode" name="accessCode" required maxlength="20" autocomplete="off" spellcheck="false">')}
<button type="submit">${e(s.check)}</button><p role="alert" id="status-error" data-error></p></form><div data-status-result role="status" tabindex="-1"></div></section>
<p class="note" data-demo-note>${e(s.demo)}</p></main>
<script type="application/json" id="cleanliness-strings">${JSON.stringify({ ...s, lang }).replaceAll('<', '\\u003c')}</script>
<script src="/public/cleanliness.js"></script></body></html>`;
}
