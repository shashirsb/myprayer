const ymd = d => d.toISOString().slice(0, 10);
const plus = (s, n) => ymd(new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000));
const dow = s => new Date(Date.parse(s + 'T00:00:00Z')).getUTCDay();
const lastOfMonth = s => { const d = new Date(Date.parse(s + 'T00:00:00Z')); return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
const monthEnds = (from, to) => { const out = []; let cur = lastOfMonth(from); while (cur <= to) { if (cur >= from) out.push(cur); cur = lastOfMonth(plus(cur, 1)); } return out; };
let bad = 0, yearA = 0, febD = 0;
for (let i = 0; i < 1500; i++) {
  const today = plus('2026-01-01', i), tomorrow = plus(today, 1);
  const ends = monthEnds(plus(tomorrow, 6), plus(today, 72));
  const yearEnd = ends.find(x => x.endsWith('-12-31')), febEnd = ends.find(x => x.slice(5, 7) === '02');
  const boundA = yearEnd ?? ends[0]; if (!boundA) { bad++; console.log('no A', today); continue; }
  const aEnd = plus(boundA, 4), endC = ends[0]; let sC = plus(endC, -2); while (dow(sC) === 0) sC = plus(sC, -1);
  const cEnd = plus(sC, 14), endD = febEnd ?? ends[ends.length > 1 ? 1 : 0], dTo = plus(endD, 2);
  if (yearEnd) yearA++; if (febEnd) febD++;
  const maxD = plus(today, 90);
  if (boundA < tomorrow || sC < tomorrow || plus(endD, -1) < tomorrow || aEnd > maxD || cEnd > maxD || dTo > maxD || ends.length < 2) { bad++; console.log('bad', today, ends.join(','), boundA, sC, endD); }
}
console.log('days simulated 1500, problems', bad, 'with year end as A', yearA, 'with Feb end as D', febD);
