// Shared helpers for the Red Team Phase 3 (E-ticketing) browser journeys.
import { launch, newPage, signIn, base, wait, text, dcPassword } from '../phase1/lib.mjs';
import { mkdirSync } from 'node:fs';
export { launch, newPage, signIn, base, wait, text, dcPassword };
export const OUT = process.env.OUT ?? new URL('../../../../red-team/phase3/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const six = process.env.TEMPLE === 'six';
const pw0 = { dc: dcPassword, eo: 'Synthetic-EO-Pass-2026!', arjun: 'Banyan-Copper-Lake-5530!', lakshmi: 'Saffron-Harbor-Quill-8841!', ravi: 'Tamarind-Ridge-Echo-2275!' };
const logins0 = { dc: 'syn-girish-bhat', eo: 'syn-meera-rao', arjun: 'syn-arjun-hegde', lakshmi: 'syn-lakshmi-gowda', ravi: 'syn-ravi-kumar' };
export const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
export const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
export const as = async (b, who, errs = []) => { const p = await newPage(b, errs); p.on('dialog', d => d.accept()); const s = await signIn(p, logins[who], pw[who]); if (!s.camera) throw new Error('sign-in failed for ' + who + ' ' + JSON.stringify(s).slice(0, 200)); return p; };
export const links = p => p.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)).filter(x => !/^#/.test(x)));
export const jsClick = (p, sel) => p.$eval(sel, e => e.click());

export const sixPw = { dc: dcPassword, eo: 'Quartz-Lantern-Harbor-6001a!', arjun: 'Quartz-Lantern-Harbor-6002b!', lakshmi: 'Quartz-Lantern-Harbor-6003c!', ravi: 'Quartz-Lantern-Harbor-6004d!', kavya: 'Quartz-Lantern-Harbor-6005e!' };
export const sixLogins = { dc: 'syn-girish-bhat', eo: 'syn-six-eo', arjun: 'syn-six-arjun', lakshmi: 'syn-six-lakshmi', ravi: 'syn-six-ravi', kavya: 'syn-six-kavya' };
export const pw = six ? sixPw : pw0;
export const logins = six ? sixLogins : logins0;
export const SIX = six;
