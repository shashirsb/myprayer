// Gap hunt for Temple institutions: every internal link on every institutions page opens (200) for the role that sees it: no dead links, no 403 behind a button.
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionsContractWorld } from './institutions-contract-world.ts';
import { institutionsPages, institutionsRoles } from './institutions-ui-contract.test.ts';

test('institutions: every link on every page opens for the role that sees it', async () => {
  const { h, sessions, records, temple } = await institutionsContractWorld();
  const pages = institutionsPages(records, temple).filter(p => !/nope/.test(p));
  const bad: string[] = [], checked = new Set<string>();
  for (const [role, session] of institutionsRoles(sessions)) {
    for (const url of pages) {
      const r = await h.request(url, session);
      if (r.status !== 200) continue;
      for (const m of r.text.matchAll(/<a\b[^>]*\shref="(\/(?:temple|ministry)\/[^"#]*)[^"]*"/g)) {
        const href = m[1].replaceAll('&amp;', '&');
        if (/^\/temple\/(institutions|notices\/institutions)/.test(href) === false && !/^\/ministry\/institutions/.test(href)) continue;
        const key = role + ' ' + href;
        if (checked.has(key)) continue; checked.add(key);
        const x = await h.request(href, session);
        if (x.status !== 200) bad.push(`${role}: ${href} → ${x.status} (on ${url})`);
      }
    }
  }
  assert.equal(bad.length, 0, bad.slice(0, 15).join('\n'));
});
