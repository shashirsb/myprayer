// Local assistive models for SH-05 (pre-GCP batch 11), PROVISIONAL. Deterministic, explainable keyword and token-overlap scorers: no outside
// model, no training on live data, nothing sent off the server. Each model version ships with a LABELLED SYNTHETIC evaluation set written by
// engineering (not devotee data); AI-1 refuses a helper whose accuracy on its set is below the threshold. Changing a lexicon means a new version.
import type { Priority } from './grievance-policy.ts';

export const triageVersion = 'triage-lexicon-v1';
export const duplicatesVersion = 'dup-jaccard-v1';

// Category cues (English and Kannada stems). A cue matches a whole word or a word starting with it.
const lexicon: Record<string, string[]> = {
  darshan: ['darshan', 'queue', 'line', 'waiting', 'wait', 'crowd', 'pushed', 'gate', 'ದರ್ಶನ', 'ಸರತಿ'],
  seva: ['seva', 'ticket', 'booking', 'booked', 'pooja', 'archana', 'abhisheka', 'slot', 'ಸೇವೆ', 'ಟಿಕೆಟ್'],
  prasada: ['prasada', 'prasad', 'food', 'meal', 'laddu', 'kitchen', 'stale', 'served', 'ಪ್ರಸಾದ', 'ಊಟ'],
  accommodation: ['room', 'rooms', 'stay', 'lodge', 'check-in', 'checkin', 'bed', 'cottage', 'ವಸತಿ', 'ಕೊಠಡಿ'],
  cleanliness: ['washroom', 'toilet', 'dirty', 'clean', 'cleaned', 'garbage', 'smell', 'water', 'tap', 'drinking', 'ಶೌಚಾಲಯ', 'ಸ್ವಚ್ಛ', 'ಕಸ'],
  donations: ['donation', 'donated', 'hundi', 'receipt', 'refund', 'upi', 'paid', 'charged', 'ದೇಣಿಗೆ', 'ರಸೀದಿ', 'ಹುಂಡಿ'],
  'staff-conduct': ['rude', 'shouted', 'misbehaved', 'bribe', 'demanded', 'abused', 'staff', 'guard', 'priest', 'ಲಂಚ', 'ಅಸಭ್ಯ'],
  safety: ['wheelchair', 'elderly', 'disabled', 'ramp', 'fell', 'slipped', 'injured', 'fainted', 'stampede', 'fire', 'ambulance', 'ಗಾಯ', 'ವೃದ್ಧ'],
};
// Priority cues on top of the category's default priority (GR-1): urgent wins over high.
const urgentCues = ['fell', 'slipped', 'injured', 'injury', 'fainted', 'bleeding', 'stampede', 'fire', 'ambulance', 'missing', 'ಗಾಯ'];
const highCues = ['bribe', 'demanded', 'abused', 'charged', 'twice', 'refund', 'ಲಂಚ'];

export const redact = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, ' ').replace(/(\+?91[\s-]?)?[6-9]\d{9}\b/g, ' ').replace(/\b\d{6,}\b/g, ' ');
const words = (s: string) => redact(s).toLowerCase().split(/[^\p{L}\p{M}\p{N}-]+/u).filter(Boolean);
const hits = (ws: string[], cues: string[]) => cues.filter(c => ws.some(w => w === c || (c.length >= 4 && w.startsWith(c))));

export function triage(text: string, defaults: Map<string, Priority>) {
  const ws = words(text);
  const scored = Object.entries(lexicon).map(([category, cues]) => ({ category, matched: hits(ws, cues) })).filter(x => x.matched.length)
    .sort((a, b) => b.matched.length - a.matched.length || Object.keys(lexicon).indexOf(a.category) - Object.keys(lexicon).indexOf(b.category));
  const top = scored[0], total = scored.reduce((n, x) => n + x.matched.length, 0);
  const category = top?.category ?? 'other';
  const urgent = hits(ws, urgentCues), high = hits(ws, highCues);
  const base = defaults.get(category) ?? 'normal';
  const priority: Priority = urgent.length ? 'urgent' : high.length && base === 'normal' ? 'high' : base;
  return { category, priority, confidencePercent: top ? Math.round(top.matched.length * 100 / total) : 0,
    explanation: [...(top ? [`${category}: ${top.matched.join(', ')}`] : ['no category cue: other']), ...(urgent.length ? ['urgent: ' + urgent.join(', ')] : high.length ? ['high: ' + high.join(', ')] : [])] };
}
const stop = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'for', 'was', 'were', 'is', 'are', 'it', 'not', 'no', 'we', 'i', 'my', 'our', 'me', 'with', 'by', 'this', 'that', 'there', 'from', 'be', 'been', 'had', 'has', 'have', 'very', 'all', 'during', 'near']);
export const tokens = (text: string) => new Set(words(text).filter(w => w.length > 2 && !stop.has(w)));
export function similarityPercent(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let both = 0; for (const t of a) if (b.has(t)) both++;
  return Math.round(both * 100 / (a.size + b.size - both));
}

// ---- Labelled synthetic evaluation sets (engineering-written; never devotee data). ----
export const triageFixture: { text: string; category: string; priority: Priority }[] = [
  { text: 'We waited four hours in the darshan queue and people pushed at the gate.', category: 'darshan', priority: 'normal' },
  { text: 'The queue line near the east gate did not move for two hours.', category: 'darshan', priority: 'normal' },
  { text: 'An elderly man fainted in the darshan queue and no ambulance came.', category: 'safety', priority: 'urgent' },
  { text: 'My seva ticket was booked online but the counter said the slot was full.', category: 'seva', priority: 'normal' },
  { text: 'Archana booking shows paid but no ticket was issued.', category: 'seva', priority: 'normal' },
  { text: 'The laddu prasada was stale and the meal hall served cold food.', category: 'prasada', priority: 'normal' },
  { text: 'Kitchen staff served food without gloves.', category: 'prasada', priority: 'normal' },
  { text: 'Our room was not cleaned at check-in and the bed sheets were dirty.', category: 'accommodation', priority: 'normal' },
  { text: 'The cottage booking was cancelled without telling us.', category: 'accommodation', priority: 'normal' },
  { text: 'Washrooms near the north gate were dirty and the smell was bad.', category: 'cleanliness', priority: 'normal' },
  { text: 'Drinking water tap at the queue complex was dry all morning.', category: 'cleanliness', priority: 'normal' },
  { text: 'Garbage was left near the pond for three days.', category: 'cleanliness', priority: 'normal' },
  { text: 'I donated by UPI but no donation receipt was given.', category: 'donations', priority: 'high' },
  { text: 'I was charged twice for the hundi offering and need a refund.', category: 'donations', priority: 'high' },
  { text: 'A guard demanded a bribe to let us in early.', category: 'staff-conduct', priority: 'high' },
  { text: 'The priest shouted at my mother and was rude.', category: 'staff-conduct', priority: 'high' },
  { text: 'There is no ramp for wheelchair users at the main entrance.', category: 'safety', priority: 'urgent' },
  { text: 'A child slipped on the wet steps and was injured.', category: 'safety', priority: 'urgent' },
  { text: 'ಶೌಚಾಲಯ ಸ್ವಚ್ಛವಾಗಿರಲಿಲ್ಲ, ಕಸ ತುಂಬಿತ್ತು.', category: 'cleanliness', priority: 'normal' },
  { text: 'ದರ್ಶನ ಸರತಿ ಸಾಲಿನಲ್ಲಿ ಮೂರು ಗಂಟೆ ಕಾಯಬೇಕಾಯಿತು.', category: 'darshan', priority: 'normal' },
  { text: 'ಪ್ರಸಾದ ಸರಿಯಾಗಿ ಇರಲಿಲ್ಲ.', category: 'prasada', priority: 'normal' },
  { text: 'ದೇಣಿಗೆ ನೀಡಿದರೂ ರಸೀದಿ ಸಿಗಲಿಲ್ಲ.', category: 'donations', priority: 'high' },
  { text: 'Parking attendants were helpful; please add more shade.', category: 'other', priority: 'normal' },
  { text: 'Please publish the festival timings earlier on the website.', category: 'other', priority: 'normal' },
  { text: 'The guard was rude to elderly devotees at the ramp.', category: 'staff-conduct', priority: 'high' },
];
export const duplicateFixture: { a: string; b: string; duplicate: boolean }[] = [
  { a: 'Washrooms near the north gate were not cleaned during the evening rush.', b: 'North gate washrooms not cleaned in the evening rush hours.', duplicate: true },
  { a: 'Drinking water tap at the queue complex was dry all morning.', b: 'The drinking water tap in the queue complex was dry this morning.', duplicate: true },
  { a: 'Laddu prasada counter closed early on Sunday.', b: 'Prasada laddu counter closed early Sunday evening.', duplicate: true },
  { a: 'A guard demanded a bribe to let us in early.', b: 'Guard at the east gate demanded a bribe for early entry.', duplicate: true },
  { a: 'Washrooms near the north gate were not cleaned during the evening rush.', b: 'Laddu prasada counter closed early on Sunday.', duplicate: false },
  { a: 'Our room was not cleaned at check-in.', b: 'The priest shouted at my mother and was rude.', duplicate: false },
  { a: 'Seva ticket booked online but slot was full at the counter.', b: 'Drinking water tap at the queue complex was dry all morning.', duplicate: false },
  { a: 'No ramp for wheelchair users at the main entrance.', b: 'Garbage was left near the pond for three days.', duplicate: false },
];
export function evaluateTriage(defaults: Map<string, Priority>) {
  const results = triageFixture.map(f => { const t = triage(f.text, defaults); return { ok: t.category === f.category && t.priority === f.priority, category: t.category === f.category }; });
  return { version: triageVersion, cases: results.length, accuracyPercent: Math.round(results.filter(r => r.ok).length * 100 / results.length),
    categoryAccuracyPercent: Math.round(results.filter(r => r.category).length * 100 / results.length) };
}
export function evaluateDuplicates(thresholdPercent: number) {
  const results = duplicateFixture.map(f => (similarityPercent(tokens(f.a), tokens(f.b)) >= thresholdPercent) === f.duplicate);
  return { version: duplicatesVersion, cases: results.length, accuracyPercent: Math.round(results.filter(Boolean).length * 100 / results.length) };
}
