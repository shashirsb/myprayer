// Shared helpers for the Red Team Phase 1 browser journeys (headless Chrome, real sign-in with password + synthetic camera).
import puppeteer from 'puppeteer-core';
import { readFileSync, mkdirSync } from 'node:fs';
export const base = process.env.RT_BASE ?? 'https://localhost:8232';
export const out = process.env.OUT ?? new URL('../../../../red-team/phase1/shots/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
export const dcPassword = readFileSync(new URL('../../../../red-team/.local/login-password', import.meta.url), 'utf8').trim();
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const launch = () => puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, ignoreHTTPSErrors: true,
  args: ['--no-sandbox', '--ignore-certificate-errors', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
export const newPage = async (browser, errors = []) => { const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1366, height: 900 });
  p.on('pageerror', e => errors.push('pageerror ' + p.url() + ' ' + e));
  p.on('response', r => { if (r.status() >= 400 && !/favicon|\/v1\/session$|\/v1\/password$/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
  return p; };
export const text = p => p.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText);
export const signIn = async (p, login, secret) => {
  await p.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await p.type('#password-form [name=login]', login); await p.type('#password-form [name=password]', secret);
  await p.click('#password-form button[type=submit]'); await wait(2500);
  if (!(await p.$('#frame:not([hidden])'))) return { camera: false, url: p.url(), text: await p.evaluate(() => document.body.innerText) };
  for (let i = 0; i < 3; i++) { await p.click('#frame').catch(() => {}); await wait(i === 0 ? 1800 : 900); }
  await wait(2500); return { camera: true, url: p.url() };
};
