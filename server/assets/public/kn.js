// Kannada for the public ticket page (provisional wording: awaiting the department's language review, like the complaint page, GR-8).
// The page and its messages are written in English by the server; this script swaps the words on screen for Kannada, including the answers that
// appear after a booking, a payment or a search. Numbers, dates, ticket numbers and money stay as they are. Anything not listed stays in English.
const kn = {
  'Skip to content': 'ವಿಷಯಕ್ಕೆ ಹೋಗಿ', 'Darshan and seva tickets': 'ದರ್ಶನ ಮತ್ತು ಸೇವಾ ಟಿಕೆಟ್‌ಗಳು', 'Practice version: payments here are simulated and no money moves.': 'ಅಭ್ಯಾಸ ಆವೃತ್ತಿ: ಇಲ್ಲಿನ ಪಾವತಿಗಳು ಅಣಕು, ಯಾವುದೇ ಹಣ ಚಲಿಸುವುದಿಲ್ಲ.',
  'Choose a date (IST)': 'ದಿನಾಂಕ ಆಯ್ಕೆಮಾಡಿ (IST)', 'Book tickets': 'ಟಿಕೆಟ್ ಕಾಯ್ದಿರಿಸಿ', 'Join waitlist': 'ಕಾಯುವ ಪಟ್ಟಿಗೆ ಸೇರಿ', 'Find my ticket': 'ನನ್ನ ಟಿಕೆಟ್ ಹುಡುಕಿ',
  'Slots': 'ಸ್ಲಾಟ್‌ಗಳಿವೆ', 'No slots': 'ಸ್ಲಾಟ್ ಇಲ್ಲ', 'No slots on this date.': 'ಈ ದಿನಾಂಕದಂದು ಸ್ಲಾಟ್ ಇಲ್ಲ.', 'No open slots on this day. Choose another date above.': 'ಈ ದಿನ ತೆರೆದ ಸ್ಲಾಟ್ ಇಲ್ಲ. ಮೇಲೆ ಬೇರೆ ದಿನಾಂಕ ಆಯ್ಕೆಮಾಡಿ.',
  'No slots scheduled for the next seven days. Please check again later.': 'ಮುಂದಿನ ಏಳು ದಿನಗಳಿಗೆ ಸ್ಲಾಟ್ ಇಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ನೋಡಿ.',
  'Offering': 'ಸೇವೆ', 'Time (IST)': 'ಸಮಯ (IST)', 'Places left': 'ಉಳಿದ ಸ್ಥಳಗಳು', 'Online places left': 'ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿದ ಸ್ಥಳಗಳು', 'Per person': 'ಪ್ರತಿ ವ್ಯಕ್ತಿಗೆ', 'No limit': 'ಮಿತಿ ಇಲ್ಲ', 'Whole day': 'ಇಡೀ ದಿನ',
  'Approved price changes': 'ಅನುಮೋದಿತ ಬೆಲೆ ಬದಲಾವಣೆಗಳು', 'Book': 'ಕಾಯ್ದಿರಿಸಿ', 'Paid places': 'ಪಾವತಿಸುವ ಸ್ಥಳಗಳು', 'This is a group booking': 'ಇದು ಗುಂಪು ಕಾಯ್ದಿರಿಸುವಿಕೆ',
  'Group leader (for group bookings)': 'ಗುಂಪಿನ ನಾಯಕ (ಗುಂಪಿಗೆ ಮಾತ್ರ)', 'Mobile number (to find your ticket again)': 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (ಟಿಕೆಟ್ ಮತ್ತೆ ಹುಡುಕಲು)', 'Send me SMS updates about this booking (optional)': 'ಈ ಕಾಯ್ದಿರಿಸುವಿಕೆಯ ಬಗ್ಗೆ SMS ಕಳುಹಿಸಿ (ಐಚ್ಛಿಕ)',
  'Select a slot to see the estimated total.': 'ಅಂದಾಜು ಒಟ್ಟು ಮೊತ್ತ ನೋಡಲು ಸ್ಲಾಟ್ ಆಯ್ಕೆಮಾಡಿ.', 'Check the number of paid places.': 'ಪಾವತಿಸುವ ಸ್ಥಳಗಳ ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.', 'Booking and payment': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ ಮತ್ತು ಪಾವತಿ',
  'Practice: make the payment fail': 'ಅಭ್ಯಾಸ: ಪಾವತಿ ವಿಫಲವಾಗುವಂತೆ ಮಾಡಿ',
  'Pay (simulated)': 'ಪಾವತಿಸಿ (ಅಣಕು)', 'Pay by UPI': 'UPI ಮೂಲಕ ಪಾವತಿಸಿ', 'Refresh status': 'ಸ್ಥಿತಿ ನವೀಕರಿಸಿ', 'Booking number': 'ಬುಕಿಂಗ್ ಸಂಖ್ಯೆ', 'Mobile number used': 'ಬಳಸಿದ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', 'Mobile number': 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
  'Waitlist for a full slot': 'ತುಂಬಿದ ಸ್ಲಾಟ್‌ಗೆ ಕಾಯುವ ಪಟ್ಟಿ', 'Places': 'ಸ್ಥಳಗಳು', 'Check my place': 'ನನ್ನ ಸ್ಥಾನ ನೋಡಿ', 'Take the offered places': 'ನೀಡಿದ ಸ್ಥಳಗಳನ್ನು ತೆಗೆದುಕೊಳ್ಳಿ', 'Leave the waitlist': 'ಕಾಯುವ ಪಟ್ಟಿಯಿಂದ ಹೊರಬನ್ನಿ',
  'Ticket counter queue': 'ಟಿಕೆಟ್ ಕೌಂಟರ್ ಸರದಿ', 'Offerings and prices': 'ಸೇವೆಗಳು ಮತ್ತು ಬೆಲೆಗಳು', 'Status': 'ಸ್ಥಿತಿ', 'Amount': 'ಮೊತ್ತ', 'Pay before': 'ಇದರೊಳಗೆ ಪಾವತಿಸಿ', 'Ticket number': 'ಟಿಕೆಟ್ ಸಂಖ್ಯೆ', 'Date': 'ದಿನಾಂಕ', 'Starts': 'ಪ್ರಾರಂಭ', 'Ends': 'ಮುಕ್ತಾಯ',
  'Offering ': 'ಸೇವೆ ', 'Paid': 'ಪಾವತಿಸಿದ್ದು', 'Reason': 'ಕಾರಣ', 'Payment': 'ಪಾವತಿ', 'Receipt': 'ರಸೀದಿ', 'Place in the waitlist': 'ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿ ಸ್ಥಾನ', 'Free places': 'ಉಚಿತ ಸ್ಥಳಗಳು',
  'awaiting payment': 'ಪಾವತಿ ಬಾಕಿ', 'paid': 'ಪಾವತಿಸಲಾಗಿದೆ', 'booked': 'ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ', 'confirmed': 'ದೃಢಪಟ್ಟಿದೆ', 'expired': 'ಅವಧಿ ಮುಗಿದಿದೆ', 'failed': 'ಪಾವತಿ ವಿಫಲವಾಗಿದೆ', 'cancelled': 'ರದ್ದಾಗಿದೆ', 'refunded': 'ಹಣ ಮರುಪಾವತಿಸಲಾಗಿದೆ',
  'Enter the 10-digit mobile number used for this service.': 'ಈ ಸೇವೆಗೆ ಬಳಸಿದ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.', 'Enter a 10-digit mobile number.': '10 ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
  'Check the booking number and the mobile number on your booking.': 'ಬುಕಿಂಗ್ ಸಂಖ್ಯೆ ಮತ್ತು ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.', 'The booking number and mobile number do not match. Check both and try again.': 'ಬುಕಿಂಗ್ ಸಂಖ್ಯೆ ಮತ್ತು ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ. ಎರಡನ್ನೂ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  'Ticket recovery is temporarily locked. Please try again later.': 'ಟಿಕೆಟ್ ಹುಡುಕಾಟ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಾಕ್ ಆಗಿದೆ. ದಯವಿಟ್ಟು ನಂತರ ಪ್ರಯತ್ನಿಸಿ.', 'Check the mobile number used for this booking.': 'ಈ ಕಾಯ್ದಿರಿಸುವಿಕೆಗೆ ಬಳಸಿದ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.',
  'Check the number of places or coupons requested.': 'ಕೇಳಿದ ಸ್ಥಳಗಳ ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.', 'Online booking is closed. Please contact the temple counter.': 'ಆನ್‌ಲೈನ್ ಕಾಯ್ದಿರಿಸುವಿಕೆ ಮುಚ್ಚಲಾಗಿದೆ. ದಯವಿಟ್ಟು ದೇವಾಲಯದ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.',
  'Availability has changed. Check the date and choose another time or a smaller quantity.': 'ಲಭ್ಯತೆ ಬದಲಾಗಿದೆ. ದಿನಾಂಕ ನೋಡಿ, ಬೇರೆ ಸಮಯ ಅಥವಾ ಕಡಿಮೆ ಸಂಖ್ಯೆ ಆಯ್ಕೆಮಾಡಿ.', 'Too many attempts. Wait before trying again.': 'ಹಲವು ಪ್ರಯತ್ನಗಳಾಗಿವೆ. ಸ್ವಲ್ಪ ಕಾಯ್ದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  'We could not confirm the result. Check the status or retry with the same details.': 'ಫಲಿತಾಂಶವನ್ನು ದೃಢೀಕರಿಸಲು ಆಗಲಿಲ್ಲ. ಸ್ಥಿತಿ ನೋಡಿ ಅಥವಾ ಅದೇ ವಿವರಗಳೊಂದಿಗೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', 'This request could not be completed. Check your details or contact the temple counter.': 'ವಿನಂತಿ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ. ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಅಥವಾ ದೇವಾಲಯದ ಕೌಂಟರ್ ಸಂಪರ್ಕಿಸಿ.',
  'Payment did not go through. No money was taken. You can pay again below, or book again.': 'ಪಾವತಿ ಆಗಲಿಲ್ಲ. ಹಣ ತೆಗೆದುಕೊಂಡಿಲ್ಲ. ಕೆಳಗೆ ಮತ್ತೆ ಪಾವತಿಸಿ ಅಥವಾ ಮತ್ತೆ ಕಾಯ್ದಿರಿಸಿ.',
  'Your places are held. Pay before the time shown, or they go back for others.': 'ನಿಮ್ಮ ಸ್ಥಳಗಳನ್ನು ಕಾದಿರಿಸಲಾಗಿದೆ. ತೋರಿಸಿದ ಸಮಯದೊಳಗೆ ಪಾವತಿಸಿ, ಇಲ್ಲದಿದ್ದರೆ ಇತರರಿಗೆ ಹೋಗುತ್ತದೆ.',
  'Paid. Keep your booking number; show it or the ticket at the temple.': 'ಪಾವತಿಯಾಗಿದೆ. ನಿಮ್ಮ ಬುಕಿಂಗ್ ಸಂಖ್ಯೆಯನ್ನು ಇಟ್ಟುಕೊಳ್ಳಿ; ದೇವಾಲಯದಲ್ಲಿ ತೋರಿಸಿ.',
  'These places were not paid for in time and have been released. Please book again.': 'ಸಮಯಕ್ಕೆ ಪಾವತಿಯಾಗದ ಕಾರಣ ಈ ಸ್ಥಳಗಳನ್ನು ಬಿಡುಗಡೆ ಮಾಡಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಕಾಯ್ದಿರಿಸಿ.',
};
const patterns = [
  [/^Slots on (.+)$/, m => 'ಸ್ಲಾಟ್‌ಗಳು: ' + m[1]], [/^View slots on (.+)$/, m => m[1] + ' ರ ಸ್ಲಾಟ್‌ಗಳನ್ನು ನೋಡಿ'], [/^Offerings and prices on (.+)$/, m => 'ಸೇವೆಗಳು ಮತ್ತು ಬೆಲೆಗಳು: ' + m[1]],
  [/^Estimated total · (.+)$/, m => 'ಅಂದಾಜು ಒಟ್ಟು · ' + m[1]], [/^Unpaid places return after (\d+) minutes\.$/, m => 'ಪಾವತಿಸದ ಸ್ಥಳಗಳು ' + m[1] + ' ನಿಮಿಷಗಳ ನಂತರ ಹಿಂತಿರುಗುತ್ತವೆ.'],
  [/^Choose a slot above\. Up to (\d+) places per booking; groups up to (\d+) with a group leader\. (Unpaid places return after (\d+) minutes\.)$/, m => 'ಮೇಲೆ ಸ್ಲಾಟ್ ಆಯ್ಕೆಮಾಡಿ. ಒಂದು ಕಾಯ್ದಿರಿಸುವಿಕೆಗೆ ' + m[1] + ' ಸ್ಥಳಗಳು; ಗುಂಪಿಗೆ ' + m[2] + ' ವರೆಗೆ. ಪಾವತಿಸದ ಸ್ಥಳಗಳು ' + m[4] + ' ನಿಮಿಷಗಳ ನಂತರ ಹಿಂತಿರುಗುತ್ತವೆ.'],
  [/^since (.+)$/, m => m[1] + ' ರಿಂದ'],
];
const tr = s => { const t = s.trim(); if (!t) return s; const hit = kn[t] ?? kn[t.replace(/\s+/g, ' ')] ?? (() => { for (const [re, f] of patterns) { const m = re.exec(t); if (m) return f(m); } return null; })(); return hit ? s.replace(t, hit) : s; };
let busy = false;
function run(root) {
  if (busy) return; busy = true;
  try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { if (n.parentElement?.closest('script,style,[data-no-translate]')) continue; const v = tr(n.data); if (v !== n.data) n.data = v; }
    for (const e of root.querySelectorAll ? root.querySelectorAll('[placeholder],[title],[aria-label],input[type=submit]') : []) {
      for (const a of ['placeholder', 'title', 'aria-label']) if (e.hasAttribute(a)) { const v = tr(e.getAttribute(a)); if (v !== e.getAttribute(a)) e.setAttribute(a, v); }
    }
  } finally { busy = false; }
}
run(document.body);
new MutationObserver(() => run(document.body)).observe(document.body, { childList: true, subtree: true, characterData: true });
