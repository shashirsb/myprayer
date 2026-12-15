// Module 10 public page: a temple's devotee help and complaint page, in Kannada (default) or English. It offers the complaint form and the
// private status check (reference AND access code). It carries no case data: the script posts to the public endpoints and shows only what
// they return. The Kannada wording is an engineering draft awaiting departmental language review (GR-8).
import { escapeHtml as e } from './drawer.ts';
import { serviceNav } from './devotee-public.ts';
import type { Grievances } from './grievances.ts';
import type { Lang } from './grievance-policy.ts';
import { grievancePolicy } from './grievance-policy.ts';

const strings = {
  en: {
    smsUpdates: 'Send me SMS updates when the status of this complaint changes (mobile number only).',
    codeHead: 'Check by SMS code', codeIntro: 'No access code with you? Get a one-time code by SMS on the mobile number given with the complaint.',
    sendCode: 'Send code', codeLabel: 'One-time code from the SMS', verify: 'Check status',
    recoverHead: 'Lost your access code?', recoverIntro: 'We send the access code again by SMS to the mobile number given with the complaint, after you enter a one-time code.',
    recover: 'Send my access code',
    actionsHead: 'Add to your complaint', attach: 'Photo or document (JPEG, PNG or PDF, up to 512 KB)', attachSubmit: 'Attach file', attached: 'File attached.',
    appealHead: 'Not satisfied with the resolution?', appealReason: 'Why you are appealing', appealSubmit: 'Appeal', appealed: 'Your appeal has been received. A different officer will look at it.',
    feedbackHead: 'How was your complaint handled?', rating: 'Rating', ratings: ['1 — very poor', '2 — poor', '3 — fair', '4 — good', '5 — very good'], comment: 'Comment (optional)', feedbackSubmit: 'Send feedback', thanks: 'Thank you for your feedback.',
    codeSent: 'If this complaint has a mobile number, a one-time code has been sent to it.',
    title: 'Devotee help and complaints', switchTo: 'ಕನ್ನಡ', switchLang: 'kn',
    choose: 'What do you want to do?', chooseSubmit: 'Tell the temple about a problem', chooseStatus: 'See the answer to my complaint',
    nextHead: 'What happens next', next: ['You get a reference and a private access code. Write both down.', 'The temple help desk sends your complaint to a grievance officer, who answers by the date shown.', 'Come back here with the reference and the code to read the answer.'],
    noCode: 'No access code with you, or lost it?',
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
      code_invalid: 'That code is not correct.', code_expired: 'That code has expired. Ask for a new one.', code_attempts_exhausted: 'Too many wrong codes. Ask for a new one.',
      too_many_codes: 'Too many codes today for this complaint. Try again tomorrow or visit the help desk.', too_many_complaints: 'Too many complaints from here in the last hour. Please try later or visit the help desk.',
      duplicate_complaint: 'The same complaint was already received. Check its status with your reference.', source_blocked: 'Complaints from here are not accepted right now. Please visit the help desk.',
      attachment_type_not_allowed: 'Only JPEG, PNG or PDF files.', attachment_too_large: 'The file is too large.', too_many_attachments: 'No more files can be added.', case_resolved: 'The complaint is resolved; files can no longer be added.',
      appeal_window_closed: 'The time for an appeal has passed.', appeal_limit_reached: 'This complaint has already been appealed.', reason_required: 'Write the reason in at least 10 characters.',
      feedback_already_recorded: 'Feedback was already given.', feedback_window_closed: 'The time for feedback has passed.', invalid_rating: 'Choose a rating.',
      generic: 'It could not be sent. Please try again.' },
  },
  kn: {
    smsUpdates: 'ಈ ದೂರಿನ ಸ್ಥಿತಿ ಬದಲಾದಾಗ ನನಗೆ SMS ಕಳುಹಿಸಿ (ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಮಾತ್ರ).',
    codeHead: 'SMS ಸಂಕೇತದ ಮೂಲಕ ನೋಡಿ', codeIntro: 'ಪ್ರವೇಶ ಸಂಕೇತ ಜೊತೆಗಿಲ್ಲವೇ? ದೂರಿನೊಂದಿಗೆ ನೀಡಿದ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಒಂದು ಬಾರಿಯ ಸಂಕೇತವನ್ನು SMS ಮೂಲಕ ಪಡೆಯಿರಿ.',
    sendCode: 'ಸಂಕೇತ ಕಳುಹಿಸಿ', codeLabel: 'SMS ನಲ್ಲಿ ಬಂದ ಒಂದು ಬಾರಿಯ ಸಂಕೇತ', verify: 'ಸ್ಥಿತಿ ನೋಡಿ',
    recoverHead: 'ಪ್ರವೇಶ ಸಂಕೇತ ಕಳೆದುಹೋಯಿತೇ?', recoverIntro: 'ಒಂದು ಬಾರಿಯ ಸಂಕೇತ ನಮೂದಿಸಿದ ನಂತರ, ದೂರಿನೊಂದಿಗೆ ನೀಡಿದ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಪ್ರವೇಶ ಸಂಕೇತವನ್ನು ಮತ್ತೆ SMS ಮೂಲಕ ಕಳುಹಿಸುತ್ತೇವೆ.',
    recover: 'ನನ್ನ ಪ್ರವೇಶ ಸಂಕೇತ ಕಳುಹಿಸಿ',
    actionsHead: 'ನಿಮ್ಮ ದೂರಿಗೆ ಸೇರಿಸಿ', attach: 'ಫೋಟೋ ಅಥವಾ ದಾಖಲೆ (JPEG, PNG ಅಥವಾ PDF, 512 KB ವರೆಗೆ)', attachSubmit: 'ಕಡತ ಲಗತ್ತಿಸಿ', attached: 'ಕಡತ ಲಗತ್ತಿಸಲಾಗಿದೆ.',
    appealHead: 'ಪರಿಹಾರದಿಂದ ತೃಪ್ತರಾಗಿಲ್ಲವೇ?', appealReason: 'ಮೇಲ್ಮನವಿಯ ಕಾರಣ', appealSubmit: 'ಮೇಲ್ಮನವಿ ಸಲ್ಲಿಸಿ', appealed: 'ನಿಮ್ಮ ಮೇಲ್ಮನವಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಬೇರೆ ಅಧಿಕಾರಿ ಪರಿಶೀಲಿಸುತ್ತಾರೆ.',
    feedbackHead: 'ನಿಮ್ಮ ದೂರನ್ನು ಹೇಗೆ ನಿರ್ವಹಿಸಲಾಯಿತು?', rating: 'ಅಂಕ', ratings: ['1 — ತುಂಬಾ ಕಳಪೆ', '2 — ಕಳಪೆ', '3 — ಸಾಧಾರಣ', '4 — ಉತ್ತಮ', '5 — ತುಂಬಾ ಉತ್ತಮ'], comment: 'ಅಭಿಪ್ರಾಯ (ಐಚ್ಛಿಕ)', feedbackSubmit: 'ಪ್ರತಿಕ್ರಿಯೆ ಕಳುಹಿಸಿ', thanks: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಗೆ ಧನ್ಯವಾದಗಳು.',
    codeSent: 'ಈ ದೂರಿಗೆ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಇದ್ದರೆ, ಅದಕ್ಕೆ ಒಂದು ಬಾರಿಯ ಸಂಕೇತ ಕಳುಹಿಸಲಾಗಿದೆ.',
    title: 'ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು', switchTo: 'English', switchLang: 'en',
    choose: 'ನೀವು ಏನು ಮಾಡಬೇಕು?', chooseSubmit: 'ದೇವಸ್ಥಾನಕ್ಕೆ ಸಮಸ್ಯೆಯನ್ನು ತಿಳಿಸಿ', chooseStatus: 'ನನ್ನ ದೂರಿನ ಉತ್ತರ ನೋಡಿ',
    nextHead: 'ಮುಂದೇನು ಆಗುತ್ತದೆ', next: ['ನಿಮಗೆ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಖಾಸಗಿ ಪ್ರವೇಶ ಸಂಕೇತ ಸಿಗುತ್ತದೆ. ಎರಡನ್ನೂ ಬರೆದಿಟ್ಟುಕೊಳ್ಳಿ.', 'ದೇವಸ್ಥಾನದ ಸಹಾಯ ಕೇಂದ್ರ ನಿಮ್ಮ ದೂರನ್ನು ದೂರು ಅಧಿಕಾರಿಗೆ ಕಳುಹಿಸುತ್ತದೆ; ಅವರು ತೋರಿಸಿದ ದಿನಾಂಕದೊಳಗೆ ಉತ್ತರಿಸುತ್ತಾರೆ.', 'ಉತ್ತರ ನೋಡಲು ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಸಂಕೇತದೊಂದಿಗೆ ಇಲ್ಲಿಗೆ ಮತ್ತೆ ಬನ್ನಿ.'],
    noCode: 'ಪ್ರವೇಶ ಸಂಕೇತ ಜೊತೆಗಿಲ್ಲವೇ ಅಥವಾ ಕಳೆದುಹೋಯಿತೇ?',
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
      code_invalid: 'ಆ ಸಂಕೇತ ಸರಿಯಿಲ್ಲ.', code_expired: 'ಸಂಕೇತದ ಅವಧಿ ಮುಗಿದಿದೆ. ಹೊಸದನ್ನು ಪಡೆಯಿರಿ.', code_attempts_exhausted: 'ಹಲವು ತಪ್ಪು ಸಂಕೇತಗಳು. ಹೊಸದನ್ನು ಪಡೆಯಿರಿ.',
      too_many_codes: 'ಇಂದು ಈ ದೂರಿಗೆ ಹಲವು ಸಂಕೇತಗಳನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ. ನಾಳೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಬನ್ನಿ.', too_many_complaints: 'ಕಳೆದ ಒಂದು ಗಂಟೆಯಲ್ಲಿ ಇಲ್ಲಿಂದ ಹಲವು ದೂರುಗಳು ಬಂದಿವೆ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಬನ್ನಿ.',
      duplicate_complaint: 'ಇದೇ ದೂರು ಈಗಾಗಲೇ ಬಂದಿದೆ. ಉಲ್ಲೇಖ ಸಂಖ್ಯೆಯಿಂದ ಸ್ಥಿತಿ ನೋಡಿ.', source_blocked: 'ಇಲ್ಲಿಂದ ದೂರುಗಳನ್ನು ಸದ್ಯ ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ. ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಬನ್ನಿ.',
      attachment_type_not_allowed: 'JPEG, PNG ಅಥವಾ PDF ಕಡತಗಳು ಮಾತ್ರ.', attachment_too_large: 'ಕಡತ ತುಂಬಾ ದೊಡ್ಡದಿದೆ.', too_many_attachments: 'ಇನ್ನು ಕಡತಗಳನ್ನು ಸೇರಿಸಲಾಗದು.', case_resolved: 'ದೂರು ಪರಿಹಾರವಾಗಿದೆ; ಕಡತ ಸೇರಿಸಲಾಗದು.',
      appeal_window_closed: 'ಮೇಲ್ಮನವಿಯ ಅವಧಿ ಮುಗಿದಿದೆ.', appeal_limit_reached: 'ಈ ದೂರಿಗೆ ಈಗಾಗಲೇ ಮೇಲ್ಮನವಿ ಸಲ್ಲಿಸಲಾಗಿದೆ.', reason_required: 'ಕಾರಣವನ್ನು ಕನಿಷ್ಠ 10 ಅಕ್ಷರಗಳಲ್ಲಿ ಬರೆಯಿರಿ.',
      feedback_already_recorded: 'ಪ್ರತಿಕ್ರಿಯೆ ಈಗಾಗಲೇ ನೀಡಲಾಗಿದೆ.', feedback_window_closed: 'ಪ್ರತಿಕ್ರಿಯೆಯ ಅವಧಿ ಮುಗಿದಿದೆ.', invalid_rating: 'ಅಂಕ ಆಯ್ಕೆಮಾಡಿ.',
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
      <p class="check"><input type="checkbox" id="smsUpdates" name="smsUpdates" value="yes"> <label for="smsUpdates">${e(s.smsUpdates)}</label></p>
      <p class="hint">${e(s.privacy)}</p>
      <button type="submit">${e(s.submit)}</button><p role="alert" id="grievance-error" data-error></p>
    </form><div data-result role="status" tabindex="-1"></div>` : `<p class="note" data-closed>${e(s.closed)}</p>`;
  const codeBase = `/v1/public/temples/${e(encodeURIComponent(view.temple.registryCode))}/grievances`;
  // M10-03/04 (pre-GCP batch 5): status by a one-time SMS code, access-code recovery, and (after a status check) attachments, appeal and feedback.
  const support = `<details class="public-more" id="no-code" data-no-code><summary>${e(s.noCode)}</summary><section aria-labelledby="code-head"><h2 id="code-head" tabindex="-1">${e(s.codeHead)}</h2><p>${e(s.codeIntro)}</p>
<form id="support-code-form" data-support-code action="${codeBase}/code" data-verify="${codeBase}/code/verify" data-purpose="status" novalidate>
${label('code-reference', s.reference, `<input id="code-reference" name="reference" required maxlength="60" autocomplete="off" spellcheck="false" placeholder="${e(view.temple.registryCode)}/GRV/000001">`)}
<button type="submit" data-step="send">${e(s.sendCode)}</button>
<div data-code-step hidden>${label('code-value', s.codeLabel, '<input id="code-value" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern="\\d{4,8}">')}<button type="button" data-step="verify">${e(s.verify)}</button></div>
<p role="alert" id="code-error" data-error></p></form><div data-support-result role="status" tabindex="-1"></div></section>
<section aria-labelledby="recover-head"><h2 id="recover-head" tabindex="-1">${e(s.recoverHead)}</h2><p>${e(s.recoverIntro)}</p>
<form id="support-recover-form" data-support-code action="${codeBase}/code" data-verify="${codeBase}/code/verify" data-purpose="recovery" novalidate>
${label('recover-reference', s.reference, `<input id="recover-reference" name="reference" required maxlength="60" autocomplete="off" spellcheck="false" placeholder="${e(view.temple.registryCode)}/GRV/000001">`)}
<button type="submit" data-step="send">${e(s.sendCode)}</button>
<div data-code-step hidden>${label('recover-code', s.codeLabel, '<input id="recover-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern="\\d{4,8}">')}<button type="button" data-step="verify">${e(s.recover)}</button></div>
<p role="alert" id="recover-error" data-error></p></form><div data-support-result role="status" tabindex="-1"></div></section></details>
<section id="case-actions" aria-labelledby="actions-head" hidden><h2 id="actions-head">${e(s.actionsHead)}</h2>
<form id="support-attach-form" action="${codeBase}/attachments" novalidate>${label('attach-file', s.attach, '<input id="attach-file" name="file" type="file" accept="image/jpeg,image/png,application/pdf">')}
<button type="submit">${e(s.attachSubmit)}</button><p role="alert" id="attach-error" data-error></p></form>
<form id="support-appeal-form" action="${codeBase}/appeal" novalidate hidden><h3>${e(s.appealHead)}</h3>${label('appeal-reason', s.appealReason, '<textarea id="appeal-reason" name="reason" rows="4" required minlength="10" maxlength="1000"></textarea>')}
<button type="submit">${e(s.appealSubmit)}</button><p role="alert" id="appeal-error" data-error></p></form>
<form id="support-feedback-form" action="${codeBase}/feedback" novalidate hidden><h3>${e(s.feedbackHead)}</h3><fieldset><legend>${e(s.rating)}</legend>
${s.ratings.map((r, i) => `<p class="check"><input type="radio" id="rating-${i + 1}" name="rating" value="${i + 1}"> <label for="rating-${i + 1}">${e(r)}</label></p>`).join('')}</fieldset>
${label('feedback-comment', s.comment, '<textarea id="feedback-comment" name="comment" rows="3" maxlength="500"></textarea>')}
<button type="submit">${e(s.feedbackSubmit)}</button><p role="alert" id="feedback-error" data-error></p></form>
<div data-actions-result role="status" tabindex="-1"></div></section>`;
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(s.title)} · ${e(view.temple.name)}</title><link rel="stylesheet" href="/public/grievance.css"></head>
<body class="public-help"><a class="public-skip" href="#service-content">${lang === 'kn' ? 'ಮುಖ್ಯ ವಿಷಯಕ್ಕೆ ಹೋಗಿ' : 'Skip to content'}</a><header><p class="temple">${e(view.temple.name)}</p><h1>${e(s.title)}</h1><a class="lang" href="${e(base)}?lang=${s.switchLang}" lang="${s.switchLang}" data-switch-lang="${s.switchLang}">${e(s.switchTo)}</a>${serviceNav(view.temple.registryCode, 'grievances', lang)}</header>
<main id="service-content" tabindex="-1"><p class="public-lead">${e(s.intro)}</p>
<nav class="public-choose" aria-label="${e(s.choose)}"><h2>${e(s.choose)}</h2>${view.open ? `<a href="#submit-head" data-choose="submit"><b>${e(s.chooseSubmit)}</b><span aria-hidden="true">›</span></a>` : ''}<a href="#status-head" data-choose="status"><b>${e(s.chooseStatus)}</b><span aria-hidden="true">›</span></a></nav>
${view.open ? `<div class="public-next"><h2>${e(s.nextHead)}</h2><ol>${s.next.map(x => `<li>${e(x)}</li>`).join('')}</ol></div>` : ''}
<section aria-labelledby="submit-head"><h2 id="submit-head" tabindex="-1">${e(s.submitHead)}</h2>${submit}</section>
<section aria-labelledby="status-head"><h2 id="status-head" tabindex="-1">${e(s.statusHead)}</h2>
<form id="status-form" data-public-status action="/v1/public/temples/${e(encodeURIComponent(view.temple.registryCode))}/grievances/status" method="post" novalidate>
${label('reference', s.reference, `<input id="reference" name="reference" required maxlength="60" autocomplete="off" spellcheck="false" placeholder="${e(view.temple.registryCode)}/GRV/000001">`)}
${label('accessCode', s.accessCode, '<input id="accessCode" name="accessCode" required maxlength="20" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX">')}
<button type="submit">${e(s.check)}</button><p role="alert" id="status-error" data-error></p></form><div data-status-result role="status" tabindex="-1"></div></section>${support}<p class="note" data-demo-note>${e(s.demo)}</p></main>
<script type="application/json" id="grievance-strings">${JSON.stringify({ ...s, lang, categories: Object.fromEntries(view.categories.map(([id, en, kn]) => [id, lang === 'kn' ? kn : en])) }).replaceAll('<', '\\u003c')}</script>
<script src="/public/grievance.js"></script></body></html>`;
  return html;
}
