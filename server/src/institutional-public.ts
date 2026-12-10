// Public temple page for module 19 (IN-12): published cards only, server-rendered with no script. It shows what the temple's staff published
// and a different approver cleared; it never shows names, contacts, personal records, finances or clinical information.
import type { HospitalityServices } from './hospitality-services.ts';
import { languageLabels } from './institutional-policy.ts';

const e = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const headings: Record<string, string> = { programmes: 'Programmes and cultural events', publications: 'Publications and media', courses: 'Religious education', schemes: 'Scholarships', affiliates: 'Affiliated hospitals and charities' };

export async function institutionalPublicPage(h: HospitalityServices, code: string, langParam: string | null) {
  const view = await h.institutional.publicView(code);
  if (!view) return null;
  const known = languageLabels.map(([k]) => k), lang = langParam && known.includes(langParam) ? langParam : (view.open ? view.languages[0] : 'en') ?? 'en';
  const body = !view.open ? '<p class="note" data-institutions-closed>Nothing has been published here yet.</p>'
    : Object.entries(view.sections).map(([k, cards]) => `<section aria-labelledby="h-${e(k)}" data-public-section="${e(k)}"><h2 id="h-${e(k)}">${e(headings[k] ?? k)}</h2>${(cards as { number: string; texts: Record<string, { title: string; summary: string }>; link?: string; mediaUrl?: string; mediaType?: string; mediaBytes?: number }[]).map(c => {
      const t = c.texts[lang] ?? c.texts[view.languages[0]] ?? Object.values(c.texts)[0];
      return `<article data-public-card="${e(c.number)}"><h3>${e(t?.title)}</h3><p>${e(t?.summary)}</p>${c.link ? `<p><a href="${e(c.link)}" rel="noopener noreferrer nofollow" data-public-link>Visit the institution's own site</a><br><small>Clinical and personal records are kept only in that institution's own system.</small></p>` : ''}${c.mediaUrl ? `<p><a href="${e(c.mediaUrl)}" download data-public-media>Download (${e(c.mediaType ?? '')}, ${Math.max(1, Math.round((c.mediaBytes ?? 0) / 1024))} KB)</a></p>` : ''}</article>`;
    }).join('')}</section>`).join('');
  const base = '/temples/' + encodeURIComponent(view.temple.code) + '/institutions';
  const langs = view.open ? view.languages.map(l => `<a href="${e(base)}?lang=${e(l)}" lang="${e(l)}" data-switch-lang="${e(l)}">${e(languageLabels.find(([k]) => k === l)?.[1] ?? l)}</a>`).join(' · ') : '';
  return `<!doctype html><html lang="${e(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Temple services · ${e(view.temple.name)}</title><link rel="stylesheet" href="/public/grievance.css"></head>
<body><header><p class="temple">${e(view.temple.name)}</p><h1>Temple services and programmes</h1></header><main data-public-institutions>${langs ? `<p data-languages>${langs}</p>` : ''}${body}</main></body></html>`;
}
