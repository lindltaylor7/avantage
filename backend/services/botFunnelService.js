import { db } from '../db/connection.js';
import { asksAboutPrice } from './botIntent.js';
import { LEAD_ORIGIN_COLUMNS, leadOrigin } from './leadOrigin.js';
import { PHONE_MATCH_KEY_SQL, applyLeadVisibility, phoneMatchKey } from './leadService.js';
import { isLostStatus, leadHasGraduated, loadSalesFunnelStatuses } from './salesFunnelStage.js';
import {
  TODO_LISTS, changesFromActivity, changesFromSession, llmHealth, parseAnswers,
  priceSplit, summariseFunnel, todoListFor, windowOpen
} from './botFunnel.js';

/**
 * El recorrido de cada conversación del bot (`bot_conversations`) y el informe
 * de la pantalla «Rendimiento del bot».
 *
 * Lo que escribe tiene las mismas tres reglas que `botQualityService`: no
 * lanza, no se espera y sobrevive a que falte la migración. Medir una
 * conversación no puede ser la causa de que se caiga.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const UNANSWERED_MS = 15 * 60 * 1000;
const LIST_LIMIT = 50;
const CHUNK = 500;
const NOT_A_MESSAGE = ['reaction', 'revoke', 'edit', 'system', 'ephemeral'];

const missingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE';

async function inChunks(values, run) {
  const rows = [];
  for (let i = 0; i < values.length; i += CHUNK) rows.push(...await run(values.slice(i, i + CHUNK)));
  return rows;
}

export class BotFunnelService {
  constructor({ leadService = null, handoffService = null, qualityService = null, isCourtesy = () => false } = {}) {
    this.leadService = leadService;
    this.handoffService = handoffService;
    this.qualityService = qualityService;
    this.isCourtesy = isCourtesy;
    // Las escrituras van en fila: nadie las espera, y sin orden el primer hito
    // podría llegar a la base antes que el alta de su conversación.
    this.tail = Promise.resolve();
  }

  // ── Escritura ───────────────────────────────────────────────────────────

  /** Un mensaje del contacto que el bot va a atender. */
  inbound(waId, text, { first = false } = {}) {
    if (first) {
      this.#enqueue(() => db('bot_conversations').insert({ wa_id: waId, started_at: new Date() }));
    }
    const stamp = first ? [] : ['replied_at'];
    if (asksAboutPrice(text)) stamp.push('price_asked_at');
    return this.#apply(waId, { stamp });
  }

  recordActivity(entry) {
    return this.#apply(entry?.waId, changesFromActivity(entry));
  }

  recordSession(waId, data) {
    return this.#apply(waId, changesFromSession(data));
  }

  #enqueue(job) {
    this.tail = this.tail.then(job).catch((error) => {
      if (!missingTable(error)) console.error('❌ [Bot Embudo] No se pudo anotar el hito:', error.message);
    });
    return this.tail;
  }

  /**
   * Escribe sobre la ÚLTIMA conversación del contacto. Si no hay ninguna —la
   * que estaba a medias cuando se desplegó esto— no se inventa: entraría al
   * embudo sin la mitad de su recorrido.
   */
  #apply(waId, changes) {
    const { stamp = [], set = null, bump = null } = changes || {};
    if (!waId || (!stamp.length && !set && !bump)) return this.tail;
    const at = new Date();

    return this.#enqueue(async () => {
      const row = await db('bot_conversations').where({ wa_id: waId }).orderBy('id', 'desc').first();
      if (!row) return;
      const patch = { ...(set || {}) };
      for (const column of stamp) if (!row[column]) patch[column] = at;
      if (bump) patch[bump] = Number(row[bump] || 0) + 1;
      if (Object.keys(patch).length) await db('bot_conversations').where({ id: row.id }).update(patch);
    });
  }

  // ── Lectura ─────────────────────────────────────────────────────────────

  async report({ days = 30, source = '', viewer = null } = {}) {
    const now = Date.now();
    const since = new Date(now - days * DAY_MS);
    const previousSince = new Date(now - 2 * days * DAY_MS);

    const [{ rows, recordingSince, available }, contacts, quality] = await Promise.all([
      this.#conversations(previousSince),
      this.#contacts(since),
      this.qualityService ? this.qualityService.summary({ days }) : null
    ]);

    const leads = await this.#leadIndex([...rows.map((r) => r.wa_id), ...contacts.keys()]);
    const originOf = (waId) => describeOrigin(leads.get(waId));
    const matches = (waId) => {
      if (!source) return true;
      const origin = originOf(waId);
      return origin.platformKey === source || origin.adKey === source;
    };

    const inPeriod = rows.filter((r) => new Date(r.started_at) >= since);
    const current = inPeriod.filter((r) => matches(r.wa_id));
    // Contra un período que no se registró completo la comparación diría que
    // se mejoró cuando lo único que cambió es que se empezó a medir.
    const comparable = !!recordingSince && new Date(recordingSince) <= previousSince;
    const previous = comparable
      ? rows.filter((r) => new Date(r.started_at) < since && matches(r.wa_id))
      : null;
    const previousFunnel = previous?.length ? summariseFunnel(previous) : null;

    return {
      days,
      available,
      recordingSince,
      funnel: summariseFunnel(current),
      previous: previousFunnel && { total: previousFunnel.total, booked: previousFunnel.booked, bookingRate: previousFunnel.bookingRate },
      price: priceSplit(current),
      attendance: await this.#attendance(current, now),
      // La salud es del bot entero: filtrarla por anuncio escondería una caída.
      health: { ...llmHealth(inPeriod), quality },
      sources: sourceOptions([...inPeriod.map((r) => r.wa_id), ...contacts.keys()], originOf),
      todo: await this.#todo({ contacts, leads, matches, originOf, days, viewer, now })
    };
  }

  async #conversations(since) {
    try {
      const [rows, first] = await Promise.all([
        db('bot_conversations').where('started_at', '>=', since).orderBy('id'),
        db('bot_conversations').min({ at: 'started_at' }).first()
      ]);
      return { rows, recordingSince: first?.at || null, available: true };
    } catch (error) {
      if (missingTable(error)) return { rows: [], recordingSince: null, available: false };
      throw error;
    }
  }

  /** Quienes tuvieron mensajes en el período: el último de todos y el último suyo. */
  async #contacts(since) {
    const newest = db('whatsapp_messages')
      .where('received_at', '>=', since)
      .whereNotIn('message_type', NOT_A_MESSAGE)
      .groupBy('wa_id')
      .select('wa_id')
      .max({ last_id: 'id' })
      .select(db.raw("MAX(CASE WHEN direction = 'inbound' THEN received_at END) AS last_inbound_at"))
      .as('n');
    const rows = await db('whatsapp_messages as m').join(newest, 'm.id', 'n.last_id')
      .select('m.wa_id', 'm.direction', 'm.body', 'm.message_type', 'm.received_at', 'm.contact_name', 'n.last_inbound_at');
    return new Map(rows.map((r) => [r.wa_id, r]));
  }

  /**
   * wa_id → ficha, por la cadena exacta y después por los últimos 9 dígitos,
   * que son los dos caminos de `findByPhone()`. Entre gemelas gana la primera.
   */
  async #leadIndex(waIds) {
    const ids = [...new Set(waIds)];
    const keys = [...new Set(ids.map(phoneMatchKey).filter(Boolean))];
    const columns = [...new Set(['id', 'full_name', 'phone', 'status', 'sales_funnel_at', 'assigned_to', 'assigned_user_id', ...LEAD_ORIGIN_COLUMNS])];
    const found = [
      ...await inChunks(ids, (part) => db('leads').whereIn('phone', part).orderBy('id').select(columns)),
      ...await inChunks(keys, (part) => db('leads')
        .whereRaw(`${PHONE_MATCH_KEY_SQL} IN (${part.map(() => '?').join(',')})`, part).orderBy('id').select(columns))
    ];
    const exact = new Map();
    const byKey = new Map();
    for (const lead of found) {
      if (!exact.has(lead.phone)) exact.set(lead.phone, lead);
      const key = phoneMatchKey(lead.phone);
      if (key && !byKey.has(key)) byKey.set(key, lead);
    }
    return new Map(ids.map((id) => [id, exact.get(id) || byKey.get(phoneMatchKey(id)) || null]));
  }

  /** Qué pasó con las reuniones que reservó el bot. El vacío es "sin registrar". */
  async #attendance(conversations, now) {
    const booked = conversations.filter((c) => c.booked_at);
    const result = { booked: booked.length, attended: 0, missed: 0, unregistered: 0, upcoming: 0, cancelled: 0 };
    if (!booked.length) return result;

    const meetings = await inChunks([...new Set(booked.map((c) => c.wa_id))], (part) => db('scheduled_meetings')
      .whereIn('wa_id', part).orderBy('id', 'desc')
      .select('wa_id', 'start_time', 'attendance', 'cancelled_at', 'created_at'));

    for (const conversation of booked) {
      // La última de ESTA conversación: si reprogramó, manda la nueva. El
      // margen existe porque el hito y la reunión se escriben por separado.
      const from = new Date(conversation.booked_at).getTime() - 5 * 60 * 1000;
      const own = meetings.filter((m) => m.wa_id === conversation.wa_id && new Date(m.created_at).getTime() >= from);
      const meeting = own.find((m) => !m.cancelled_at) || own[0];
      if (!meeting) result.unregistered += 1;
      else if (meeting.cancelled_at) result.cancelled += 1;
      else if (meeting.attendance === 'asistio') result.attended += 1;
      else if (meeting.attendance === 'no_asistio') result.missed += 1;
      else if (new Date(meeting.start_time).getTime() > now) result.upcoming += 1;
      else result.unregistered += 1;
    }
    return result;
  }

  /**
   * A quién hay que atender. Sale de la sesión, los mensajes y las
   * derivaciones, que ya existían: funciona desde el primer día.
   */
  async #todo({ contacts, leads, matches, originOf, days, viewer, now }) {
    const waIds = [...contacts.keys()].filter(matches);
    const leadIds = [...new Set(waIds.map((id) => leads.get(id)?.id).filter(Boolean))];

    const [sessions, handoffs, meetings, salesStatuses, visibility] = await Promise.all([
      inChunks(waIds, (part) => db('whatsapp_bot_sessions').whereIn('wa_id', part).select('wa_id', 'answers')),
      this.handoffService ? this.handoffService.list({ days, pending: true, limit: 1000 }) : [],
      this.#liveMeetings(waIds, leadIds, now),
      loadSalesFunnelStatuses(),
      this.#visibleLeadIds(leadIds, viewer)
    ]);
    const answersOf = new Map(sessions.map((s) => [s.wa_id, parseAnswers(s.answers)]));
    const handoffOf = new Map(handoffs.map((h) => [h.wa_id, h]));

    const buckets = new Map(TODO_LISTS.map(({ key }) => [key, []]));
    for (const waId of waIds) {
      const lead = leads.get(waId);
      // Cada quien ve sus leads: esta pantalla no es otra puerta a los ajenos.
      if (lead && visibility.ids && !visibility.ids.has(lead.id)) continue;

      const message = contacts.get(waId);
      const answers = answersOf.get(waId) || {};
      const handoff = handoffOf.get(waId);
      const graduated = !!lead && leadHasGraduated(lead, salesStatuses);
      const askedPrice = !!(answers.__priceAsks || answers.__scheduling?.priceAsks);

      const list = todoListFor({
        unanswered: message.direction === 'inbound'
          && now - new Date(message.received_at).getTime() > UNANSWERED_MS
          && !this.isCourtesy(message.body),
        waitingAdvisor: !!handoff,
        hasMeeting: meetings.waIds.has(waId) || (lead && meetings.leadIds.has(lead.id)),
        // Al que ya trabaja el closer no lo persigue esta lista, salvo que
        // tenga una derivación sin atender: esa sí es de alguien.
        discarded: !!lead && (isLostStatus(lead.status) || (graduated && !handoff)) || !!answers.__closedReason,
        sawSlots: !!answers.__scheduling?.slots?.length,
        askedPrice
      });
      if (!list) continue;

      buckets.get(list).push({
        waId,
        leadId: lead?.id || null,
        name: lead?.full_name || message.contact_name || waId,
        board: graduated ? 'ventas' : 'setter',
        // Sin cuenta enlazada el texto no vale: «Kevin» es el valor por defecto
        // del alta y diría que alguien tiene a cargo un lead que no es de nadie.
        assignedTo: handoff?.assigned_to || (lead?.assigned_user_id ? lead.assigned_to : null) || null,
        origin: originOf(waId).label,
        askedPrice,
        reason: list === 'espera_asesor' ? handoff.reason : null,
        lastMessage: String(message.body || `[${message.message_type}]`).slice(0, 220),
        lastFromContact: message.direction === 'inbound',
        since: list === 'espera_asesor' ? handoff.created_at : message.received_at,
        windowOpen: windowOpen(message.last_inbound_at, now)
      });
    }

    return {
      scope: visibility.ids ? 'mine' : 'all',
      lists: TODO_LISTS.map(({ key, label }) => {
        // Primero a quien todavía se le puede escribir, y de esos el más reciente.
        const rows = buckets.get(key).sort((a, b) => (b.windowOpen - a.windowOpen) || (new Date(b.since) - new Date(a.since)));
        return { key, label, total: rows.length, truncated: rows.length > LIST_LIMIT, rows: rows.slice(0, LIST_LIMIT) };
      })
    };
  }

  async #liveMeetings(waIds, leadIds, now) {
    // Una reunión de hace un mes no quita de la lista a quien volvió a escribir.
    const live = () => db('scheduled_meetings').whereNull('cancelled_at').where('start_time', '>=', new Date(now - 7 * DAY_MS));
    const [byWa, byLead] = await Promise.all([
      inChunks(waIds, (part) => live().whereIn('wa_id', part).select('wa_id')),
      inChunks(leadIds, (part) => live().whereIn('lead_id', part).select('lead_id'))
    ]);
    return { waIds: new Set(byWa.map((m) => m.wa_id)), leadIds: new Set(byLead.map((m) => m.lead_id)) };
  }

  async #visibleLeadIds(leadIds, viewer) {
    const { viewerId, setterFunnelStatuses } = await this.leadService.visibilityQueryFor(viewer);
    if (!viewerId) return { ids: null };
    const rows = await inChunks(leadIds, (part) => applyLeadVisibility(
      db('leads').whereIn('leads.id', part), { viewerId, setterFunnelStatuses }
    ).select('leads.id'));
    return { ids: new Set(rows.map((r) => r.id)) };
  }
}

/** De dónde vino, con las claves del filtro. La respuesta es de `leadOrigin()`. */
function describeOrigin(lead) {
  if (!lead) return { platformKey: 'platform:Sin ficha', adKey: null, label: 'Sin ficha' };
  const origin = leadOrigin(lead);
  const platform = origin.platform || 'Otro';
  const adName = origin.adName || origin.headline || origin.adId;
  return {
    platformKey: `platform:${platform}`,
    platform,
    adKey: origin.adId ? `ad:${platform}:${origin.adId}` : null,
    label: origin.adId ? `${platform} · ${adName}` : platform
  };
}

function sourceOptions(waIds, originOf) {
  const platforms = new Map();
  const ads = new Map();
  for (const waId of new Set(waIds)) {
    const origin = originOf(waId);
    const add = (map, key, label) => map.set(key, { key, label, total: (map.get(key)?.total || 0) + 1 });
    add(platforms, origin.platformKey, origin.platform || origin.label);
    if (origin.adKey) add(ads, origin.adKey, origin.label);
  }
  const sorted = (map) => [...map.values()].sort((a, b) => b.total - a.total);
  return { platforms: sorted(platforms), ads: sorted(ads) };
}

