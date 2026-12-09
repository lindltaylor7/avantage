import { db } from '../db/connection.js';
import { listCapNotice } from './bridgeContract.js';
import { phoneMatchKey } from './leadService.js';
import {
  CHANNEL_LABELS,
  LEAD_MESSAGES_SCHEMA_VERSION,
  MAX_MESSAGE_ROWS,
  MESSAGE_TRAIL_FLOOR,
  directionLabel,
  messageText,
  messageTypeLabel,
  referralAdId,
  senderLabel
} from './leadMessageTrail.js';

export { LEAD_MESSAGES_SCHEMA_VERSION, MAX_MESSAGE_ROWS, MESSAGE_TRAIL_FLOOR };

/**
 * El historial de mensajes de los leads, una fila por mensaje.
 *
 * **No tiene tabla propia**, como Cobranzas, el Reporte de Leads y el archivo
 * de contratos firmados: son `whatsapp_messages` y `page_messages` mirados
 * desde el trabajo de medir anuncios. Una tabla paralela obligaría a escribir
 * cada mensaje en dos lados y el día que se separaran nadie sabría cuál dice la
 * verdad.
 *
 * Tres decisiones que lo ordenan todo:
 *
 *  1. **El lead se resuelve por teléfono, igual que en todo el resto del CRM**
 *     (`phoneMatchKey`, los últimos 9 dígitos, más la cadena exacta): el
 *     `wa_id` llega como lo manda Meta (`51999922762`) y el teléfono de la
 *     ficha como lo escribió quien llenó el formulario (`+51 999 922 762`).
 *     Comparados tal cual, la conversación quedaría sin lead — que es el mismo
 *     fallo que `findByPhone()` existe para evitar.
 *
 *  2. **La conversación que NO se pudo enlazar con ninguna ficha se publica
 *     igual**, marcada «Sin lead en el CRM». Esconderla es exactamente el
 *     fallo que `orphanConversationService` vino a tapar: una persona que
 *     escribió, a la que el bot hasta le contestó, y que no figura en ningún
 *     tablero. En una hoja, además, es gratis.
 *
 *  3. **Nada de esto escribe**: es un puente de lectura. No hay un POST, no se
 *     marca nada como leído y no se toca el funnel.
 */
export class LeadMessageTrailService {
  /**
   * Las filas de mensajes del período.
   *
   * `leadIds` acota a un conjunto de leads —es lo que usa el exportable, para
   * que la hoja de mensajes y la de "Ruta de leads" hablen de los mismos
   * leads— y, cuando va, las conversaciones sin ficha quedan fuera: no
   * pertenecen a ningún lead de la hoja y aparecerían como filas huérfanas que
   * ninguna otra hoja explica. Sin `leadIds` (el puente de lectura) salen
   * todas, que es donde se las va a buscar.
   *
   * `desde` nunca puede ser anterior al piso del alcance: el piso es la
   * decisión de la dirección sobre qué se publica y no un valor por defecto
   * que un parámetro pueda bajar.
   */
  async list({ desde = null, hasta = null, leadIds = null, offset = 0, limit = MAX_MESSAGE_ROWS } = {}) {
    const avisos = [];
    const piso = this.#resolveFloor(desde, avisos);
    const tope = Math.min(Number(limit) || MAX_MESSAGE_ROWS, MAX_MESSAGE_ROWS);
    const salto = Math.max(Number(offset) || 0, 0);

    const idsPedidos = leadIds ? new Set(leadIds.map(Number).filter(Number.isFinite)) : null;
    if (idsPedidos && idsPedidos.size === 0) {
      return this.#empty({ piso, hasta, tope, salto, avisos });
    }

    const { leadByExactPhone, leadByKey } = await this.#leadIndex(idsPedidos);

    const [entrega, page] = await Promise.all([
      this.#whatsappRows({ piso, hasta }),
      this.#pageRows({ piso, hasta, incluir: !idsPedidos })
    ]);
    const whatsapp = entrega.rows;

    /*
     * Si la base tenía más mensajes de los que se leyeron, se dice con los dos
     * números: sin el segundo no se sabe si falta una conversación o treinta.
     * El aviso lo arma `listCapNotice`, el mismo de los otros puentes.
     */
    const recorte = listCapNotice({
      que: 'Mensajes de WhatsApp',
      revisados: whatsapp.length,
      totales: entrega.total,
      tope: MAX_MESSAGE_ROWS
    });
    if (recorte) avisos.push(recorte);

    const referralByContact = this.#referralByContact(whatsapp);
    const autores = await this.#authorNames(whatsapp);

    const filas = [];
    let sinLead = 0;

    for (const row of whatsapp) {
      const leadId = this.#resolveLeadId(row.wa_id, { leadByExactPhone, leadByKey });
      if (idsPedidos && !idsPedidos.has(leadId)) continue;
      if (!leadId) sinLead += 1;

      filas.push({
        leadId: leadId || null,
        contactId: row.wa_id,
        phone: row.wa_id,
        channel: CHANNEL_LABELS.whatsapp,
        at: row.received_at,
        direction: directionLabel(row.direction),
        sender: senderLabel({
          direction: row.direction,
          sentByName: row.sent_by ? autores.get(row.sent_by) || null : null,
          messageType: row.message_type
        }),
        type: messageTypeLabel(row.message_type),
        text: messageText({
          messageType: row.message_type,
          body: row.body,
          mediaFilename: row.media_filename
        }),
        adSourceId: referralByContact.get(row.wa_id) || null
      });
    }

    for (const row of page) {
      /*
       * Messenger e Instagram comparten tabla y se distinguen por la cuenta
       * que recibió el mensaje: `page_id` es la Página de Facebook o la cuenta
       * profesional de Instagram (ver `instagramWebhookService`). No hay un
       * campo de plataforma, así que lo que se publica es el id de la cuenta y
       * el canal se dice "Messenger / Instagram": inventar una de las dos
       * sería afirmar un dato que la tabla no tiene.
       */
      filas.push({
        leadId: null,
        contactId: row.sender_id,
        phone: null,
        channel: 'Messenger / Instagram',
        at: row.received_at,
        direction: directionLabel('inbound'),
        sender: senderLabel({ direction: 'inbound' }),
        type: row.text === '[Adjunto]' ? messageTypeLabel('document') : messageTypeLabel('text'),
        text: messageText({ messageType: 'text', body: row.text }),
        adSourceId: null,
        pageId: row.page_id
      });
      sinLead += 1;
    }

    // Por conversación y, dentro de ella, en el orden en que se escribió: la
    // hoja se lee de corrido, así que agrupar manda sobre ordenar por fecha
    // global. Los que no tienen ficha van juntos al final, por su contacto.
    filas.sort((a, b) => {
      const ka = a.leadId ?? Number.MAX_SAFE_INTEGER;
      const kb = b.leadId ?? Number.MAX_SAFE_INTEGER;
      if (ka !== kb) return ka - kb;
      if (a.contactId !== b.contactId) return String(a.contactId).localeCompare(String(b.contactId));
      return new Date(a.at) - new Date(b.at);
    });

    const total = filas.length;
    const pagina = filas.slice(salto, salto + tope);

    if (page.length) {
      avisos.push(`${page.length} mensajes son de Messenger o Instagram y NO se pueden enlazar con `
        + 'ninguna ficha: esas tablas guardan el id del remitente que asigna Meta y no su teléfono, '
        + 'así que salen con el lead en blanco. Tampoco traen lo que respondió el equipo: el webhook '
        + 'descarta los ecos de la propia página.');
    }
    if (sinLead) {
      avisos.push(`${sinLead} mensajes quedaron sin lead en el CRM. Los de WhatsApp son `
        + 'conversaciones que el barrido de rescate todavía no adoptó (ver orphanConversationService) '
        + 'o fichas que alguien borró a propósito; conviene revisarlos antes de concluir que falta algo.');
    }

    return {
      rows: pagina,
      totalFilas: total,
      filas: pagina.length,
      offset: salto,
      limites: {
        filas_por_entrega: MAX_MESSAGE_ROWS,
        desde_el: piso,
        mensajes_anteriores_al_piso: 'no se publican'
      },
      avisos,
      resumen: {
        mensajes: total,
        conversaciones: new Set(filas.map((f) => f.contactId)).size,
        leads: new Set(filas.map((f) => f.leadId).filter(Boolean)).size,
        sin_lead: sinLead
      }
    };
  }

  /** La respuesta vacía, con el sobre completo: un cero también se explica. */
  #empty({ piso, tope, salto, avisos }) {
    return {
      rows: [],
      totalFilas: 0,
      filas: 0,
      offset: salto,
      limites: { filas_por_entrega: MAX_MESSAGE_ROWS, desde_el: piso, mensajes_anteriores_al_piso: 'no se publican' },
      avisos,
      resumen: { mensajes: 0, conversaciones: 0, leads: 0, sin_lead: 0 }
    };
  }

  /**
   * El piso efectivo, y el aviso cuando alguien pidió más atrás.
   *
   * Pedir una fecha anterior al piso no es un error —es lo natural al exportar
   * un rango viejo— pero devolver menos de lo pedido sin decirlo sí: quien
   * pide octubre y recibe noviembre tiene que poder saber por qué su
   * conversación empieza a mitad.
   */
  #resolveFloor(desde, avisos) {
    const piso = MESSAGE_TRAIL_FLOOR;
    if (desde && String(desde).slice(0, 10) < piso) {
      avisos.push(`Se pidieron mensajes desde ${String(desde).slice(0, 10)} y el alcance publicado `
        + `empieza el ${piso}: lo anterior no se incluye, así que una conversación que arrancó antes `
        + 'sale cortada por arriba y no se la está viendo completa.');
    }
    return !desde || String(desde).slice(0, 10) < piso ? piso : String(desde).slice(0, 10);
  }

  /**
   * Los dos índices con los que una conversación encuentra su ficha.
   *
   * Son dos y no uno porque hay `wa_id` que **no son teléfonos** sino ids de
   * usuario de la empresa (`PE.2379096279586501`, el 40% de los contactos de
   * anuncio del período medido el 20/10/2026): ahí `phoneMatchKey` devuelve
   * null con razón, y la ficha que nace de esa conversación guarda ESE texto en
   * `phone`. Es el mismo par de caminos que `resolveWaIdForPhone()`.
   *
   * Y un teléfono puede tener más de una ficha (la misma persona que escribió y
   * además llenó un formulario). Acá gana el **id más bajo**, que es la ficha
   * más antigua: la conversación es de la persona, y colgarla de la ficha que
   * el equipo viene trabajando desde el principio es lo que hace que la hoja de
   * mensajes y la de "Ruta de leads" hablen del mismo lead. No se usa
   * `esMejorLead()` acá a propósito: esa pregunta ("¿cuál de los gemelos es el
   * lead de verdad?") necesita el status y las etapas ganadoras, y acá lo único
   * que se decide es a qué fila pegarle un mensaje.
   */
  async #leadIndex(idsPedidos) {
    const query = db('leads').select('id', 'phone');
    if (idsPedidos) query.whereIn('id', [...idsPedidos]);

    const leads = await query.orderBy('id', 'asc');
    const leadByExactPhone = new Map();
    const leadByKey = new Map();

    for (const lead of leads) {
      const exacto = String(lead.phone || '').trim();
      if (exacto && !leadByExactPhone.has(exacto)) leadByExactPhone.set(exacto, lead.id);
      const key = phoneMatchKey(lead.phone);
      if (key && !leadByKey.has(key)) leadByKey.set(key, lead.id);
    }
    return { leadByExactPhone, leadByKey };
  }

  /** La cadena exacta primero y los últimos 9 dígitos después. */
  #resolveLeadId(waId, { leadByExactPhone, leadByKey }) {
    const exacto = leadByExactPhone.get(String(waId || '').trim());
    if (exacto) return exacto;
    const key = phoneMatchKey(waId);
    return (key && leadByKey.get(key)) || null;
  }

  /**
   * Los mensajes de WhatsApp del período, acotados y DICIENDO si se acotó.
   *
   * Se cuenta primero y se lee después con un tope, en vez de leer todo y
   * recortar en memoria: lo que hay que evitar es justamente tener las filas
   * cargadas (ver `MAX_MESSAGE_ROWS`). El conteo es barato — va por el índice
   * de `received_at` — y es lo que permite decir «se entregaron 30.000 de
   * 240.000» en lugar de entregar una hoja que parece completa.
   *
   * Se leen los más ANTIGUOS primero y no los más nuevos: lo que se viene a
   * leer es cómo arranca una conversación («desde el primer hola»), así que si
   * algo tiene que faltar es el final y no el principio.
   */
  async #whatsappRows({ piso, hasta }) {
    const base = () => {
      const q = db('whatsapp_messages').where('received_at', '>=', piso);
      if (hasta) q.andWhere('received_at', '<=', hasta);
      return q;
    };

    const [{ total }] = await base().count('* as total');
    const rows = await base()
      .select('wa_id', 'received_at', 'direction', 'message_type', 'body',
        'media_filename', 'sent_by', 'referral')
      .orderBy([{ column: 'received_at', order: 'asc' }, { column: 'id', order: 'asc' }])
      .limit(MAX_MESSAGE_ROWS);

    return { rows, total: Number(total) };
  }

  /**
   * Los mensajes directos de Messenger e Instagram.
   *
   * Sobrevive a que la tabla no exista en ese entorno (mismo cuidado que
   * `financeOptionService`): las entregas de WhatsApp son lo que esta hoja
   * tiene que mostrar sí o sí, y los mensajes de la página son una capa encima
   * — un error acá devolvería la lista vacía y de paso se llevaría toda la
   * conversación de WhatsApp.
   */
  async #pageRows({ piso, hasta, incluir }) {
    if (!incluir) return [];
    try {
      const query = db('page_messages')
        .where('received_at', '>=', piso)
        .select('page_id', 'sender_id', 'received_at', 'text');
      if (hasta) query.andWhere('received_at', '<=', hasta);
      return await query.orderBy('received_at', 'asc');
    } catch (error) {
      console.warn('⚠️ [Mensajes] No se pudieron leer los mensajes de la página:', error.message);
      return [];
    }
  }

  /**
   * El anuncio de cada conversación, resuelto UNA vez por contacto.
   *
   * Gana el referral del mensaje **más antiguo**, que es el del clic que abrió
   * el chat: un contacto puede volver a escribir desde otro anuncio meses
   * después, y en ese caso el que trajo la conversación —y al que hay que
   * acreditarle el lead— sigue siendo el primero. Es el mismo criterio de
   * `#attributionFromWhatsApp()`.
   */
  #referralByContact(rows) {
    const byContact = new Map();
    for (const row of rows) {
      if (byContact.has(row.wa_id)) continue;
      const adId = referralAdId(row.referral);
      if (adId) byContact.set(row.wa_id, adId);
    }
    return byContact;
  }

  /**
   * El nombre de cada autor, en UNA consulta para toda la entrega.
   *
   * No se hace con un `leftJoin` sobre `users` como en el hilo de la bandeja
   * porque acá se leen decenas de miles de filas y el join repetiría el nombre
   * en cada una; son cinco o seis personas en total.
   */
  async #authorNames(rows) {
    const ids = [...new Set(rows.map((r) => r.sent_by).filter(Boolean))];
    if (!ids.length) return new Map();
    const users = await db('users').whereIn('id', ids).select('id', 'name');
    return new Map(users.map((u) => [u.id, u.name]));
  }
}
