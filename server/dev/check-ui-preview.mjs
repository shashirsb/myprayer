// Audit the finished standalone file, including nested full-page detail links.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../../MyPrayer-Preview.html',import.meta.url),'utf8');
const pages=JSON.parse(html.match(/const pages=(.*);/)[1]);
const records=JSON.parse(html.match(/const records=(.*);/)[1]);
new Function(html.split('<script>').at(-1).split('</script>')[0]);
let links=0;
for(const page of pages){
  const {role,markup}=page;
  const has=path=>pages.some(p=>p.role===role && (p.path===path||p.alias===path));
  if(role==='Public'){
    assert.ok(markup.includes('href="#service-content"') && markup.includes('id="service-content"'),page.label);
  }
  if(!page.commands.length)continue;
  for(const key of ['data-nav-close','data-nav-filter','data-nav-status','data-menu-button']){
    assert.ok(markup.includes(key),page.label+' '+key);
  }
  for(const item of page.commands){
    if(!item.href.startsWith('/staff/'))assert.ok(has(item.href),page.label+' '+item.href);
  }
  for(const [,body] of markup.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)){
    for(const [tag] of body.matchAll(/<a [^>]*data-opens-drawer[^>]*>/g)){
      const path=tag.match(/href="([^"]+)"/)[1].replaceAll('&amp;','&');
      assert.ok(records[role]?.[path]||has(path),page.label+' '+path);
      links++;
    }
  }
}
for(const role of ['Officer','Approver','Ministry','Cashier','Public','login']){
  const count=pages.filter(p=>p.role===role).length;
  assert.ok(count,role);
  console.log(role,count,Object.keys(records[role]??{}).length);
}
console.log(pages.length,'screens,',links,'record links verified');
