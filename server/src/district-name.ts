// A district shown by name for Ministry readers (plain words). Nothing stores a district name yet, so a name field is used when a record has one and
// otherwise the code is turned into words: `syn-dist-1` reads "District 1", `ka-dist-demo` reads "Demo district", `karnataka-north` reads "Karnataka north".
// Only for display: links, form values and stored data keep the code.
export function districtName(code: string | null | undefined, name?: string | null): string {
  if (name && name.trim()) return name.trim();
  if (!code) return '';
  const words = code.trim().replace(/^(syn|ka)-/i, '').replace(/[_-]+/g, ' ').trim();
  const numbered = /^dist (\d+)$/i.exec(words);
  if (numbered) return 'District ' + numbered[1];
  const named = /^dist (.+)$/i.exec(words);
  const text = named ? named[1] + ' district' : words;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
