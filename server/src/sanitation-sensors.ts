// Sensor inputs for cleanliness and sanitation (module 12, SN-16): registered local synthetic devices tied to one cleaning area of one temple send
// sequenced readings. Readings are validated (physical range, age, clock skew), replays are idempotent by (sensor, sequence) and a replay with a
// different value is a conflict. A configured number of consecutive readings past the threshold opens, at most once per cooldown and never while an
// earlier breach round is still open, an inspection or a corrective action through the sanitation service. A person always closes it: the round
// closes only through an independent inspection or reinspection. Every accepted and rejected reading is evidenced against the sensor's temple.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Place } from './fund-core.ts';
import type { HospitalityStore, SanitationReading, SanitationSensor } from './hospitality-store.ts';
import { breachActionLabels, sensorKindLabels, sensorRanges } from './sanitation-policy.ts';
import { entry, fingerprint, intIn, sha256 } from './sanitation-ops-util.ts';
import type { makeSanitation } from './sanitation.ts';
import { istDay } from './settlement.ts';
import { policyVersion } from './roles.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const unitOf: Record<string, string> = { odour: 'ppm', 'bin-fill': '%', 'water-level': 'cm', footfall: 'per hour', humidity: '%' };
const severities = ['critical', 'major', 'minor'] as const;
const deviceActor = (s: Pick<SanitationSensor, 'code'>) => 'device:' + s.code;

export function makeSanitationSensors(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = ctx.core;
  const { operation, event, refuse, guarded, placeOf, synthetic, activeIn } = core;
  const configure = 'slot.configure';
  const breached = (s: Pick<SanitationSensor, 'op' | 'threshold'>, value: number) => s.op === 'gt' ? value > s.threshold : value < s.threshold;
  const view = (s: SanitationSensor) => { const { keyHash: _k, ...rest } = s; return rest; };

  // ---- Administration (executive officer): register, change, disable. The device key is returned once, when the sensor is registered. ----
  async function register(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.sensor.register');
    const { temple, place } = await core.ownTemple(op, [configure]);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const code = typeof body.code === 'string' && /^[A-Z0-9][A-Z0-9-]{1,23}$/.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
    const name = text(body.name, 3, 80);
    const kind = typeof body.kind === 'string' && sensorKindLabels.some(([k]) => k === body.kind) ? body.kind : null;
    const areaId = typeof body.area === 'string' && uuidPattern.test(body.area) ? body.area : null;
    const opSign = body.op === 'gt' || body.op === 'lt' ? body.op : null;
    const range = kind ? sensorRanges[kind] : null;
    const threshold = typeof body.threshold === 'number' ? body.threshold : typeof body.threshold === 'string' && /^-?\d{1,7}(\.\d{1,3})?$/.test(body.threshold.trim()) ? Number(body.threshold) : NaN;
    const severity = typeof body.severity === 'string' && (severities as readonly string[]).includes(body.severity) ? body.severity as SanitationSensor['severity'] : null;
    const action = typeof body.action === 'string' && breachActionLabels.some(([k]) => k === body.action) && s.breachActions.includes(body.action) ? body.action as SanitationSensor['action'] : null;
    const [ownerPerson, ownerAssignment] = typeof body.owner === 'string' && body.owner ? body.owner.split('|') : [];
    const owner = ownerPerson ? (await ctx.people(temple, op.at)).owners.find(o => o.personId === ownerPerson && (!ownerAssignment || o.assignmentId === ownerAssignment)) : undefined;
    const invalid = !s.sensorsEnabled ? 'sensors_not_enabled' : !requestKey ? 'request_key_required' : !code ? 'invalid_sensor_code' : !name ? 'name_required' : !kind ? 'invalid_kind' : !areaId ? 'area_required'
      : !opSign ? 'invalid_operator' : !Number.isFinite(threshold) || !range || threshold < range.min || threshold > range.max ? 'invalid_threshold' : !severity ? 'severity_required'
      : !action ? 'invalid_action' : action === 'corrective-action' && !owner ? (ownerPerson ? 'owner_not_eligible' : 'owner_required') : null;
    if (invalid) return refuse(op, invalid, invalid === 'owner_not_eligible' ? 409 : 400, place, undefined, { field: invalid });
    const print = fingerprint({ code, name, kind, areaId, opSign, threshold, severity, action, owner: owner?.personId ?? null });
    // The device key is generated before the transaction and shown only when this request creates the sensor.
    const secret = randomBytes(24).toString('base64url');
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const [existing] = await tx.find('sanitationSensors', { institution: temple.id, requestKey });
      if (existing) {
        if (existing.requestKey !== requestKey || (existing as SanitationSensor & { fingerprint?: string }).fingerprint !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { sensor: existing.code });
        await tx.append(event(op, 'allowed', place, existing.id, { sensor: existing.id, sensorCode: existing.code, replayed: true }));
        return { sensor: view(existing), replayed: true, deviceKey: null };
      }
      const area = await tx.get('sanitationAreas', areaId!);
      if (!area || area.institution !== temple.id) throw new Refusal('area_not_found', 409);
      if (area.status !== 'active') throw new Refusal('area_retired', 409);
      const at = op.at.toISOString();
      const id = randomUUID();
      const sensor: SanitationSensor & { fingerprint: string } = { id, institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, kind: kind!, unit: unitOf[kind!], areaId: area.id, areaCode: area.code,
        op: opSign!, threshold, severity: severity!, action: action!, ...(owner ? { ownerPersonId: owner.personId, ownerAssignmentId: owner.assignmentId } : {}), keyHash: sha256(secret), status: 'active', lastSeq: 0, streak: 0,
        version: 1, requestKey: requestKey!, fingerprint: print, createdBy: op.actor.personId, createdAt: at, history: [entry(op.actor.personId, at, 'registered', { kind: kind!, area: area.code })], ...synthetic(op) };
      if (await tx.insert('sanitationSensors', sensor) === 'duplicate') throw new Refusal('sensor_code_taken', 409, { code: code! });
      await tx.append(event(op, 'allowed', place, id, { sensor: id, sensorCode: sensor.code, kind: kind!, area: area.code, op: opSign!, threshold, severity: severity!, action: action!, owner: owner?.personId ?? 'none' }));
      return { sensor: view(sensor), replayed: false, deviceKey: id + '.' + secret };
    });
  }
  async function update(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.sensor.update');
    const doc = typeof body.sensor === 'string' && uuidPattern.test(body.sensor) ? await store.get('sanitationSensors', body.sensor) : null;
    await ctx.require(op, [configure], doc ? placeOf(doc) : null, typeof body.sensor === 'string' ? body.sensor.slice(0, 64) : undefined);
    const sensor = doc!, place = placeOf(sensor);
    const temple = await ctx.templeOf(sensor.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const version = intIn(body.version, 1, 1_000_000);
    const reason = text(body.reason, 5, 250);
    const status = body.status === undefined || body.status === '' ? sensor.status : body.status === 'active' || body.status === 'disabled' ? body.status : null;
    const threshold = body.threshold === undefined || body.threshold === '' ? sensor.threshold : typeof body.threshold === 'number' ? body.threshold : /^-?\d{1,7}(\.\d{1,3})?$/.test(String(body.threshold).trim()) ? Number(body.threshold) : NaN;
    const range = sensorRanges[sensor.kind];
    const action = body.action === undefined || body.action === '' ? sensor.action : typeof body.action === 'string' && s.breachActions.includes(body.action) && breachActionLabels.some(([k]) => k === body.action) ? body.action as SanitationSensor['action'] : null;
    const [ownerPerson, ownerAssignment] = typeof body.owner === 'string' && body.owner ? body.owner.split('|') : sensor.ownerPersonId ? [sensor.ownerPersonId, sensor.ownerAssignmentId] : [];
    const owner = ownerPerson ? (await ctx.people(temple, op.at)).owners.find(o => o.personId === ownerPerson && (!ownerAssignment || o.assignmentId === ownerAssignment)) : undefined;
    const invalid = version === null ? 'version_required' : !reason ? 'reason_required' : !status ? 'invalid_status' : !Number.isFinite(threshold) || threshold < range.min || threshold > range.max ? 'invalid_threshold'
      : !action ? 'invalid_action' : action === 'corrective-action' && !owner ? 'owner_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, sensor.id, { field: invalid });
    return guarded(op, place, sensor.id, async tx => {
      await activeIn(tx, sensor.institution, 'sanitation', ['suspended']);
      const fresh = (await tx.get('sanitationSensors', sensor.id))!;
      if (fresh.version !== version) throw new Refusal('stale_version', 409, { version: fresh.version });
      const at = op.at.toISOString();
      const set = { status: status!, threshold, action: action!, ...(owner ? { ownerPersonId: owner.personId, ownerAssignmentId: owner.assignmentId } : {}), streak: 0, version: fresh.version + 1,
        history: [...fresh.history, entry(op.actor.personId, at, 'updated', { status: status!, threshold, action: action!, reason: reason!.slice(0, 120) })] };
      if (!await tx.update('sanitationSensors', fresh.id, { version: fresh.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { sensor: fresh.id, sensorCode: fresh.code, status: status!, threshold, action: action!, from: fresh.status }));
      return { sensor: view({ ...fresh, ...set }) };
    });
  }

  // ---- Reads for temple readers (supervisors, executive officer, auditor): sensors with their latest reading and any open breach round. ----
  async function overview(session: string) {
    const op = await operation(session, 'sanitation.sensor.list');
    const { temple, place } = await ctx.myTemple(op);
    if (!ctx.fullReader(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
    const [sensors, areas, rounds] = await Promise.all([store.find('sanitationSensors', { institution: temple.id }, 2000), store.find('sanitationAreas', { institution: temple.id }, 2000), store.find('sanitationRounds', { institution: temple.id, status: ['scheduled', 'action_required', 'reinspection_due', 'submitted', 'reopened'] }, 5000)]);
    const eff = await ctx.settingsOf(temple);
    const open = new Map(rounds.filter(r => r.trigger).map(r => [r.trigger!.sensorId, { id: r.id, number: r.number, status: r.status, action: r.trigger!.action }]));
    await store.record(event(op, 'allowed', place, temple.id, { sensors: sensors.length }));
    const choices = await ctx.people(temple, op.at);
    return { temple, personId: op.actor.personId, sensors: sensors.sort((a, b) => a.code.localeCompare(b.code)).map(x => ({ ...view(x), openRound: open.get(x.id) ?? null })),
      areas: areas.filter(a => a.status === 'active').map(a => ({ id: a.id, code: a.code, name: a.name })), owners: choices.owners, settings: eff.settings, sources: eff.sources,
      kinds: sensorKindLabels, can: { configure: ctx.can(op, configure, place) } };
  }
  async function detail(session: string, id: string) {
    const op = await operation(session, 'sanitation.sensor.read');
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('sanitationSensors', id) : null;
    await ctx.require(op, ctx.fullReaderPermissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, ctx.readExtra(op));
    const sensor = doc!;
    const readings = (await store.find('sanitationReadings', { sensorId: sensor.id }, 500)).sort((a, b) => b.seq - a.seq).slice(0, 60);
    const rounds = (await store.find('sanitationRounds', { institution: sensor.institution, areaId: sensor.areaId }, 2000)).filter(r => r.trigger?.sensorId === sensor.id).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    const ids = new Set([sensor.id, ...readings.filter(r => r.breach).map(r => r.id), ...rounds.map(r => r.id)]);
    await store.record(event(op, 'allowed', placeOf(sensor), sensor.id, { sensor: sensor.id, sensorCode: sensor.code, readings: readings.length }));
    return { sensor: view(sensor), readings, rounds: rounds.map(r => ({ id: r.id, number: r.number, status: r.status, action: r.trigger!.action, value: r.trigger!.value, at: r.startsAt })),
      events: await ctx.lineageEvents(sensor.institution, ids) };
  }

  // ---- Device ingest. The device authenticates with its own key ("<sensor id>.<secret>"); the key names the sensor, so a device can write only to
  // its own area of its own temple. A refused reading is evidenced against the sensor (never with the key or the reading text). ----
  const parseKey = (token: unknown) => {
    if (typeof token !== 'string') return null;
    const [id, secret, ...rest] = token.trim().split('.');
    return !rest.length && id && uuidPattern.test(id) && secret && /^[A-Za-z0-9_-]{20,64}$/.test(secret) ? { id, secret } : null;
  };
  async function ingest(token: unknown, body: Record<string, unknown>) {
    const parsed = parseKey(token);
    const sensor = parsed ? await store.get('sanitationSensors', parsed.id) : null;
    const want = Buffer.from(sensor?.keyHash ?? '0'.repeat(64)), got = Buffer.from(sha256(parsed?.secret ?? ''));
    if (!sensor || !parsed || want.length !== got.length || !timingSafeEqual(want, got)) throw new AccessError(401, 'invalid_device_credentials');
    const now = core.clock(), place: Place = placeOf(sensor);
    const reject = async (reason: string, status: number, detail: Record<string, string | number | boolean> = {}): Promise<never> => {
      await store.record({ actor: deviceActor(sensor), actorType: 'service', action: 'sanitation.sensor.reading', outcome: 'denied', reason, institution: sensor.institution, jurisdiction: sensor.jurisdiction, record: sensor.id,
        correlation: randomUUID(), at: now, policyVersion, detail: { sensor: sensor.id, sensorCode: sensor.code, ...detail } });
      throw new AccessError(status, reason);
    };
    const temple = await ctx.templeOf(sensor.institution);
    const eff = await ctx.settingsOf(temple), s = eff.settings;
    if (sensor.status !== 'active') return reject('sensor_disabled', 403);
    if (ctx.production && !eff.productionReady) return reject('sanitation_rules_pending', 409);
    if (!s.sensorsEnabled) return reject('sensors_not_enabled', 409);
    const seq = intIn(body.seq, 1, 2_147_483_647);
    const value = typeof body.value === 'number' ? body.value : NaN;
    const measuredMs = typeof body.measuredAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(body.measuredAt) ? Date.parse(body.measuredAt) : NaN;
    const range = sensorRanges[sensor.kind];
    if (seq === null) return reject('invalid_sequence', 400);
    if (!Number.isFinite(value) || value < range.min || value > range.max) return reject('invalid_reading', 400, { seq });
    if (!Number.isFinite(measuredMs)) return reject('invalid_time', 400, { seq });
    if (measuredMs > now.getTime() + s.futureSkewMinutes * 60_000) return reject('reading_in_future', 400, { seq });
    if (now.getTime() - measuredMs > s.maxReadingAgeMinutes * 60_000) return reject('stale_reading', 409, { seq, ageMinutes: Math.round((now.getTime() - measuredMs) / 60_000) });
    const measuredAt = new Date(measuredMs).toISOString();
    const digest = fingerprint({ value, measuredAt });
    const owners = (await ctx.people(temple, now)).owners, supervisors = (await ctx.people(temple, now)).supervisors;
    for (let attempt = 0; ; attempt++) {
      try {
        return await store.transact(async tx => {
          await activeIn(tx, sensor.institution, 'sanitation');
          const fresh = await tx.get('sanitationSensors', sensor.id);
          if (!fresh || fresh.status !== 'active') throw new Refusal('sensor_disabled', 403);
          const key = sensor.id + ':' + seq;
          const [seen] = await tx.find('sanitationReadings', { key });
          const base = { sensor: sensor.id, sensorCode: sensor.code, seq: seq!, value };
          if (seen) {
            if (seen.digest !== digest) throw new Refusal('reading_conflict', 409, { seq: seq! });
            await tx.append(systemFor(sensor, now, 'allowed', { ...base, replayed: true }));
            return { accepted: true as const, replayed: true as const, reading: seen, routed: seen.routed ?? null };
          }
          const iso = now.toISOString();
          const breach = breached(fresh, value);
          const reading: SanitationReading = { id: randomUUID(), key, sensorId: sensor.id, institution: sensor.institution, jurisdiction: sensor.jurisdiction, areaId: sensor.areaId, seq: seq!, value, measuredAt,
            receivedAt: iso, digest, breach, ...(seq! < fresh.lastSeq ? { outOfOrder: true as const } : {}), ...(sensor.synthetic ? { synthetic: true as const } : {}) };
          if (seq! < fresh.lastSeq) {
            // A late arrival: kept for the record, but it changes neither the latest value nor the breach count.
            if (await tx.insert('sanitationReadings', reading) === 'duplicate') throw new Retry();
            await tx.append(systemFor(sensor, now, 'allowed', { ...base, breach, outOfOrder: true }));
            return { accepted: true as const, replayed: false as const, reading, routed: null };
          }
          const streak = breach ? fresh.streak + 1 : 0;
          let routed: { roundId: string; roundNumber: string; action: string } | null = null;
          let suppressed: string | null = null;
          let openRoundId = fresh.openRoundId, lastTriggerAt = fresh.lastTriggerAt, nextStreak = streak;
          if (openRoundId) {
            const open = await tx.get('sanitationRounds', openRoundId);
            if (!open || open.status === 'closed' || open.status === 'cancelled') openRoundId = undefined;
          }
          if (breach && streak >= s.breachSamples) {
            if (openRoundId) suppressed = 'round_open';
            else if (lastTriggerAt && now.getTime() < Date.parse(lastTriggerAt) + s.breachCooldownMinutes * 60_000) suppressed = 'cooldown';
            else {
              const opened = await ctx.openSensorRound(tx, { sensor: fresh, reading, s, temple, at: now, owners, supervisors, policy: { version: eff.policy.version, source: eff.policy.source } });
              if (opened) {
                routed = { roundId: opened.round.id, roundNumber: opened.round.number, action: opened.mode };
                reading.routed = routed; openRoundId = opened.round.id; lastTriggerAt = iso; nextStreak = 0;
              } else suppressed = 'area_retired';
            }
          }
          if (await tx.insert('sanitationReadings', reading) === 'duplicate') throw new Retry();
          const set = { lastSeq: seq!, lastValue: value, lastMeasuredAt: measuredAt, streak: nextStreak, version: fresh.version + 1,
            ...(openRoundId ? { openRoundId } : {}), ...(lastTriggerAt ? { lastTriggerAt } : {}) };
          if (!await tx.update('sanitationSensors', fresh.id, { version: fresh.version }, set, openRoundId ? [] : ['openRoundId'])) throw new Retry();
          await tx.append(systemFor(sensor, now, 'allowed', { ...base, breach, streak, ...(routed ? { round: routed.roundNumber, mode: routed.action } : {}), ...(suppressed ? { suppressed } : {}) }));
          return { accepted: true as const, replayed: false as const, reading, routed };
        });
      } catch (error) {
        if (error instanceof Retry && attempt < 4) continue;
        if (error instanceof Retry) return reject('concurrent_change_retry', 409, { seq: seq! });
        if (error instanceof Refusal) return reject(error.reason, error.status, { seq: seq!, ...(error.detail as Record<string, string | number | boolean> ?? {}) });
        throw error;
      }
    }
  }
  const systemFor = (sensor: SanitationSensor, at: Date, outcome: 'allowed' | 'denied', detail: Record<string, string | number | boolean>) =>
    ({ actor: deviceActor(sensor), actorType: 'service' as const, action: 'sanitation.sensor.reading', outcome, institution: sensor.institution, jurisdiction: sensor.jurisdiction, record: sensor.id,
      correlation: randomUUID(), at, policyVersion, detail });
  void istDay;
  return { register, update, overview, detail, ingest, kinds: sensorKindLabels, parseKey };
}
