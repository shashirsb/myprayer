// Renders the two original fictional temple logos (SVG sources in this folder) to 512x512 PNG with headless Chrome. Black, white, red, yellow only.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const here = new URL('../../../../red-team/phase1/logo/', import.meta.url).pathname;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({ width: 512, height: 512 });
for (const n of ['v1', 'v2']) { await p.setContent(`<body style="margin:0">${readFileSync(here + `svt-logo-${n}.svg`, 'utf8')}</body>`); await p.screenshot({ path: here + `svt-logo-${n}.png`, clip: { x: 0, y: 0, width: 512, height: 512 } }); }
await b.close();
