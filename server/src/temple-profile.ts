// ITMS identifiers and the source address are retained alongside the Ministry's registry fields.
export type TempleProfile = {
  temple_id: string; state: string; itms: string;
  source_system: { provider: string; itms_code: string; internal_tid: number; muzrai_grade: string; source_url: string };
  names: { official_en: string; official_kn: string; main_swamy_en: string; main_deity_normalized: string; aliases: string[] };
  location: { state: string; district: string; taluk: string; revenue_village: string; address_verified: string; address_raw_itms: string; pincode: string };
  timings?: { session: string; open: string; close: string }[];
  contact: { landline: string | null };
};

export function readTempleProfile(body: Record<string, unknown>): TempleProfile | null {
  const group = (key: string): Record<string, unknown> => {
    const value = body[key];
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  };
  const str = (value: unknown, max = 160) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
  const src = group('source_system'), names = group('names'), loc = group('location'), contact = group('contact');
  const state = str(body.state), itms = str(body.itms);
  const temple_id = state + '-' + itms;
  const rawTid = src.internal_tid ?? body.internal_tid;
  const internal_tid = typeof rawTid === 'number' || typeof rawTid === 'string' && /^\d+$/.test(rawTid) ? Number(rawTid) : NaN;
  const rawAliases = names.aliases ?? body.aliases ?? [];
  const aliases = Array.isArray(rawAliases) ? rawAliases : typeof rawAliases === 'string' ? rawAliases.split(',').map(a => a.trim()).filter(Boolean) : null;
  const hours = body.timings;
  const rows = typeof hours === 'string' ? hours.split('\n').filter(row => row.trim()).map(row => {
    const [session, open, close] = row.split('|').map(v => v.trim());
    return { session, open, close };
  }) : hours ?? [];
  if (!Array.isArray(rows) || rows.length > 32) return null;
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const timings: NonNullable<TempleProfile['timings']> = [];
  for (const row of rows) {
    if (!row || !str(row.session) || !time.test(row.open) || !time.test(row.close)) return null;
    timings.push({session: str(row.session), open: row.open, close: row.close});
  }
  const rawPhone = contact.landline ?? body.landline;
  const source_system = { provider: 'Karnataka_HRCE_ITMS', itms_code: itms, internal_tid, muzrai_grade: str(src.muzrai_grade ?? body.muzrai_grade), source_url: str(src.source_url ?? body.source_url, 500) };
  const official = { official_en: str(names.official_en ?? body.name, 120), official_kn: str(names.official_kn ?? body.official_kn), main_swamy_en: str(names.main_swamy_en ?? body.main_swamy_en), main_deity_normalized: str(names.main_deity_normalized ?? body.main_deity_normalized) };
  const place = (key: string, max = 160) => str(loc[key] ?? body[key], max);
  const location = { state: 'Karnataka', district: place('district'), taluk: place('taluk'), revenue_village: place('revenue_village'), address_verified: place('address_verified', 500), address_raw_itms: place('address_raw_itms', 500), pincode: place('pincode') };
  if (state !== 'KAR' || !/^TM\d{6}$/.test(itms) || body.temple_id !== undefined && body.temple_id !== temple_id ||
      src.itms_code !== undefined && src.itms_code !== itms || src.provider !== undefined && src.provider !== source_system.provider ||
      loc.state !== undefined && loc.state !== location.state || !Number.isSafeInteger(internal_tid) || internal_tid < 1 ||
      !source_system.muzrai_grade || !/^https:\/\/itms\.kar\.nic\.in\//i.test(source_system.source_url) ||
      Object.values(official).some(v => !v) || Object.values(location).some(v => !v) || !/^[1-9]\d{5}$/.test(location.pincode) ||
      !aliases || aliases.length > 50 || aliases.some(a => !str(a)) || rawPhone && !str(rawPhone, 40)) return null;
  return { state, itms, temple_id, source_system, names: { ...official, aliases: aliases.map(a => str(a)) }, location, ...(timings.length ? { timings } : {}), contact: { landline: str(rawPhone, 40) || null } };
}

// A registry sequence and a state-issued temple identifier are independent.
export function itmsIdentity(t: Partial<TempleProfile>): { temple_id?: string } {
  return t.state === 'KAR' && t.itms && /^TM\d{6}$/.test(t.itms) &&
    t.temple_id === t.state + '-' + t.itms && t.source_system?.itms_code === t.itms
    ? { temple_id: t.temple_id } : {};
}

export function templeIdentifier(t: { registryCode: string; temple_id?: string }) {
  return t.temple_id ? 'Temple ID ' + t.temple_id : 'Registry code ' + t.registryCode;
}
