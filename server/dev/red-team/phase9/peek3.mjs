import { launch, newPage, signIn, text, wait, people9 } from './lib9.mjs';
const b = await launch(); const p = await newPage(b, []); p.on('response', async r => { if (r.request().method() === 'POST') console.log(r.status(), r.url().slice(-40), (await r.text().catch(() => '')).slice(0, 200)); });
for (const pwd of [people9.authoriser.pass, people9.authoriser.temp]) { const s = await signIn(p, people9.authoriser.login, pwd); await wait(1500); console.log(pwd.slice(0,6), JSON.stringify(s), p.url(), (await text(p)).slice(0, 300).replace(/\n+/g, ' | ')); }
await b.close(); process.exit(0);
