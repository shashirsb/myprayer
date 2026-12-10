// Screens added in pre-GCP batch 10: the fund notice inbox (M05-02, temple finance and Ministry finance oversight), the institutional notice inbox
// (M19-02, IN-15) and the media file section of a publication (M19-02, IN-16). The services authorize every read and action.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { FundNotices } from './fund-notices.ts';
import { form, hidden, ist, key } from './hospitality-view.ts';
import type { InstitutionalNotices } from './institutional-notices.ts';
import { devoteeNoticeLabels, mimeLabels, staffNoticeLabels } from './institutional-policy.ts';
import type { InstPublication } from './institutional-store.ts';
import { chip, section, table } from './layout.ts';
import type { logRow } from './staff-notices.ts';

const e = escapeHtml;
export const fundNoticesUrl = '/temple/notices/funds';
export const ministryFundNoticesUrl = '/ministry/notices/funds';
export const institutionalNoticesUrl = '/temple/notices/institutions';
export const publicationMediaUrl = (id: string) => '/temple/institutions/publication/' + encodeURIComponent(id) + '/media';
export const publicMediaUrl = (cardId: string) => '/v1/public/institutions/media/' + encodeURIComponent(cardId);
export const batch10Scripts = ['/staff/media-upload.js'];
type Row = ReturnType<typeof logRow>;
type Note = { id: string; kind: string; title: string; body: string; createdAt: string; readAt?: string; subjectNumber?: string };
const fundKinds: [string, string][] = [['alert_raise', 'Alert raised'], ['alert_escalate', 'Alert escalated'], ['alert_resolve', 'Alert resolved']];
const label = (pairs: [string, string][], v: string) => pairs.find(([k]) => k === v)?.[1] ?? v.replace(/_/g, ' ');

function inbox(list: Note[], readAction: string, attr: string) {
  const rows = list.map(x => [`<span data-notification="${e(x.kind)}:${e(x.subjectNumber ?? '')}:${x.readAt ? 'read' : 'unread'}">${x.readAt ? '' : chip('New', 'warn') + ' '}${e(x.title)}</span><br><small>${e(x.body)}</small>`,
    e(ist(x.createdAt)), x.readAt ? '' : form(readAction, 'notice-read-' + x.id.slice(0, 8), hidden('notification', x.id), 'Mark read', true)]);
  return table({ caption: 'Your notices', head: ['Notice', 'When', ''], attrs: attr, rows, empty: 'No notices.' });
}
function deliveryLog(log: Row[] | null, kinds: [string, string][], attr: string) {
  if (!log) return '';
  return section('Delivery log (this temple)', table({ caption: 'Notices sent', head: ['Kind', 'Recipient', 'Channel', 'Status', 'Attempts', 'Record'], numeric: [4], attrs: attr,
    rows: log.map(x => [e(label(kinds, x.kind)), e(x.recipient) + (x.devotee ? ' ' + chip('devotee, consented', 'neutral') : ''), x.channel === 'sms' ? 'SMS (simulator)' : 'In-app',
      `<span data-delivery="${e(x.kind)}:${e(x.channel)}:${e(x.status)}">${e(x.status)}</span>${x.permanentFailure ? ' ' + chip('permanent failure', 'danger') : ''}${x.receipt ? ` <span data-receipt="${e(x.kind)}:${e(x.receipt.status)}">${chip('receipt: ' + x.receipt.status, x.receipt.status === 'delivered' ? 'ok' : 'danger')}</span>` : ''}${x.providerRef ? ' <small>' + e(x.providerRef) + '</small>' : ''}${x.lastError ? ' <small>' + e(x.lastError) + '</small>' : ''}`,
      String(x.attempts), e(x.subjectNumber ?? '')]), empty: 'Nothing sent yet.' }));
}

export async function fundNoticesPage(n: FundNotices, session: string, ministry: boolean): Promise<{ main: Panel }> {
  const v = await n.inbox(session);
  const back = ministry ? '/ministry/funds' : '/temple/donations/reconcile';
  return { main: drawer({ id: 'page-title', title: 'Fund variance notices', subtitle: (v.temple ? v.temple.name + ' · ' : 'Ministry finance oversight · ') + 'raised, escalated and resolved alerts', close: back, back, backLabel: ministry ? 'Fund oversight' : 'Reconciliation',
    body: '<p class="note" data-fund-notice-note>Notices name the alert reference, kind and amount only, never donor details. SMS goes only to the local simulator in this build; the channels and recipients await the department (FX-2).</p>'
      + inbox(v.notifications, '/v1/notices/funds/read', 'data-fund-notices') + deliveryLog(v.log, fundKinds, 'data-fund-notice-log') }) };
}

export async function institutionalNoticesPage(n: InstitutionalNotices, session: string): Promise<{ main: Panel }> {
  const v = await n.inbox(session);
  return { main: drawer({ id: 'page-title', title: 'Institution notices', subtitle: v.temple.name + ' · work waiting for you, and devotee SMS sent with consent', close: '/temple/institutions', back: '/temple/institutions', backLabel: 'Institutions',
    body: '<p class="note" data-institutional-notice-note>Devotee SMS are sent only with the consent recorded at the counter, carry an unsubscribe link and go to the local simulator in this build (IN-15 awaits the department).</p>'
      + inbox(v.notifications, '/v1/notices/institutional/read', 'data-institutional-notices') + deliveryLog(v.log, [...staffNoticeLabels, ...devoteeNoticeLabels], 'data-institutional-notice-log') }) };
}

// The media section of a publication drawer: what is stored, a staff download link and (for the executive officer) the upload form.
export function mediaSection(p: InstPublication, can: { upload: boolean }, settings: { mediaStorage: boolean; mediaMimeTypes: string[]; maxMediaMb: number }) {
  const stored = p.media?.stored ? `<p data-media-stored="${e(p.media.sha256.slice(0, 12))}">${chip('File stored', 'ok')} ${e(p.media.name)} · ${e(p.media.mime)} · ${p.media.sizeBytes} bytes <a href="${e(publicationMediaUrl(p.id))}" data-media-download download>Download</a></p>`
    : p.media?.erasedAt ? `<p data-media-erased>${chip('File deleted after retention', 'neutral')} ${e(ist(p.media.erasedAt))}</p>` : '<p data-media-none>No file stored.</p>';
  const accept = settings.mediaMimeTypes.join(',');
  const upload = can.upload && settings.mediaStorage && !p.media?.stored && p.status !== 'withdrawn'
    ? `<form method="post" action="/v1/institutional/publications/media" data-media-upload>${hidden('publication', p.id)}${hidden('requestKey', key('med'))}
      <label>Media file (${e(settings.mediaMimeTypes.map(m => mimeLabels.find(([k]) => k === m)?.[1] ?? m).join(', '))}; up to ${Math.min(settings.maxMediaMb, 5)} MB here) <input type="file" name="file" accept="${e(accept)}" required></label>
      <p class="consequence">${p.media ? 'The file must be exactly the one catalogued (same type, size and SHA-256).' : 'The file\'s type, size and SHA-256 become the catalogue description.'} It is kept in private storage; the public can download it only from a published card.</p>
      <p role="status" data-media-status></p><button type="submit">Upload file</button></form>` : '';
  return section('Media file', stored + upload);
}
