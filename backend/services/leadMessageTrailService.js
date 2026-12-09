import { db } from '../db/connection.js';
import { listCapNotice } from './bridgeContract.js';
import { buildStageResolver, loadFunnelStageIndex } from './funnelStageLabel.js';
import { phoneMatchKey } from './leadService.js';
import {
  CHANNEL_LABELS,
  INTERNAL_NOTE_TYPE,
  LEAD_MESSAGES_SCHEMA_VERSION,
  MAX_MESSAGE_ROWS,
  MESSAGES_IN_BOOK_LIMIT,
  MESSAGE_TRAIL_FLOOR,
  directionLabel,
  messageText,
  messageTypeLabel,
  referralAdId,
  senderLabel,
  splitForCells
} from './leadMessageTrail.js';

export {
  LEAD_MESSAGES_SCHEMA_VERSION,
  MAX_MESSAGE_ROWS,
  MESSAGES_IN_BOOK_LIMIT,
  MESSAGE_TRAIL_FLOOR
};

/**
 * El historial de mensajes de los leads, una fila por mensaje.
 *
 * **No tiene tabla propia**, como Cobranzas, el Reporte de Leads y el archivo
 * de contratos firmados: son `whatsapp_messages`, `page_messages` y
 * `lead_notes` mirados desde el trabajo de medir anuncios. Una tabla paralela
 * obligaría a escribir cada mensaje en dos lados y el día que se separaran
 * nadie sabría cuál dice la verdad.
 *
 * Cuatro decisiones que lo ordenan todo:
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
 *  3. **Las notas internas van como filas, en su lugar de la conversación.**
 *     Son el único registro que queda de una llamada telefónica, así que sin
 *     ellas la conversación tiene huecos que no se pueden explicar. Van con
 *     dirección «Interno» y no «Saliente»: el lead nunca las vio, y leerlas
 *     como algo que se le dijo al cliente es el peor error posible en una hoja
 *     con la que se escriben guiones.
 *
 *  4. **Nada de esto escribe**: es un puente de lectura. No hay un POST, no se
 *     marca nada como leído y no se toca el funnel.
 */
export class LeadMessageTrailService {
  /**
   * Las filas de mensajes.
   *
   * `leadIds` acota a un conjunto de leads —es lo que usa el exportable, para
   * que la hoja de mensajes y la de "Ruta de leads" hablen de los mismos
   * leads— y, cuando va, las conversaciones sin ficha quedan fuera: no
   * pertenecen a ningún lead de la hoja y aparecerían como filas huérfanas que
   * ninguna otra hoja explica. Sin `leadIds` (el puente de lectura) salen
   * todas, que es donde se las va a buscar.
   *
   * `desde` es opcional y por defecto NO hay piso: el alcance pedido es todo el
   * historial de esos leads, desde su primer mensaje. Cuando se pasa uno —o
   * cuando el entorno define `LEAD_MESSAGE_TRAIL_FROM`— el recorte se declara.
   */
  async list({ desde = null, hasta = null, leadIds = null, offset = 0, limit = MAX_MESSAGE_ROWS } = {}) {
    const avisos = [];
    const piso = this.#resolveFloor(desde, avisos);
    const tope = Math.min(Number(limit) || MAX_MESSAGE_ROWS, MAX_MESSAGE_ROWS);
    const salto = Math.max(Number(offset) || 0, 0);

    const idsPedidos = leadIds ? new Set(leadIds.map(Number).filter(Number.isFinite)) : null;
    if (idsPedidos && idsPedidos.size === 0) {
      return this.#empty({ piso, salto, avisos });
    }

    const { leads, leadByExactPhone, leadByKey } = await this.#leadIndex(idsPedidos);

    const [entrega, page, notas, stageIndex] = await Promise.all([
      this.#whatsappRows({ piso, hasta }),
      this.#pageRows({ piso, hasta, incluir: !idsPedidos }),
      // `null` = todas las notas, que es el caso del puente de lectura. Con un
      // `whereIn` de todos los leads de la base la consulta sería la misma con
      // una lista de miles de ids adentro.
      this.#noteRows({ piso, hasta, leadIds: idsPedidos ? [...idsPedidos] : null }),
      loadFunnelStageIndex()
    ]);
    const whatsapp = entrega.rows;
    const stageOf = buildStageResolver(stageIndex);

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

    /** Los eventos sin ordenar ni numerar: mensajes, notas y DMs de la página. */
    const eventos = [];
    let sinLead = 0;

    for (const row of whatsapp) {
      const leadId = this.#resolveLeadId(row.wa_id, { leadByExactPhone, leadByKey });
      if (idsPedidos && !idsPedidos.has(leadId)) continue;
      if (!leadId) sinLead += 1;

      eventos.push({
        leadId: leadId || null,
        contactId: row.wa_id,
        at: row.received_at,
        channel: CHANNEL_LABELS.whatsapp,
        direction: row.direction === 'outbound' ? 'outbound' : 'inbound',
        sender: senderLabel({
          direction: row.direction,
          sentByName: row.sent_by ? autores.get(row.sent_by) || null : null,
          messageType: row.message_type,
          outboundVia: row.outbound_via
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

    for (const nota of notas) {
      /*
       * El apunte del equipo, en su lugar de la conversación. Es el único
       * registro que deja una llamada —el teléfono no pasa por el sistema—, y
       * por eso la nota se intercala por su fecha en vez de ir en una lista
       * aparte: lo que se viene a leer es la secuencia.
       */
      eventos.push({
        leadId: nota.lead_id,
        contactId: null,
        at: nota.created_at,
        channel: 'Nota interna',
        direction: 'internal',
        sender: senderLabel({ direction: 'internal', sentByName: nota.author_name }),
        type: INTERNAL_NOTE_TYPE,
        text: String(nota.body || '').trim() || 'sin texto',
        adSourceId: null
      });
    }

    for (const row of page) {
      /*
       * Messenger e Instagram comparten tabla y se distinguen por la cuenta que
       * recibió el mensaje: `page_id` es la Página de Facebook o la cuenta
       * profesional de Instagram (ver `instagramWebhookService`). No hay un
       * campo de plataforma, así que lo que se publica es el canal
       * "Messenger / Instagram": inventar una de las dos sería afirmar un dato
       * que la tabla no tiene.
       */
      eventos.push({
        leadId: null,
        contactId: row.sender_id,
        at: row.received_at,
        channel: 'Messenger / Instagram',
        direction: 'inbound',
        sender: senderLabel({ direction: 'inbound' }),
        type: row.text === '[Adjunto]' ? messageTypeLabel('document') : messageTypeLabel('text'),
        text: messageText({ messageType: 'text', body: row.text }),
        adSourceId: null,
        pageId: row.page_id
      });
      sinLead += 1;
    }

    /*
     * Por lead y, dentro de él, en el orden en que se escribió: la hoja se lee
     * de corrido, así que agrupar manda sobre ordenar por fecha global. Los que
     * no tienen ficha van juntos al final, por su contacto.
     */
    eventos.sort((a, b) => {
      const ka = a.leadId ?? Number.MAX_SAFE_INTEGER;
      const kb = b.leadId ?? Number.MAX_SAFE_INTEGER;
      if (ka !== kb) return ka - kb;
      const ca = String(a.contactId ?? '');
      const cb = String(b.contactId ?? '');
      if (ka === Number.MAX_SAFE_INTEGER && ca !== cb) return ca.localeCompare(cb);
      const ta = new Date(a.at).getTime();
      const tb = new Date(b.at).getTime();
      if (ta !== tb) return ta - tb;
      // Mismo instante: el entrante antes que el saliente, porque la respuesta
      // vino después aunque el reloj diga lo mismo.
      return a.direction === 'inbound' ? -1 : 1;
    });

    const filas = this.#numberAndSplit(eventos, { leads, stageOf });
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
        filas_en_el_libro_de_campanas: MESSAGES_IN_BOOK_LIMIT,
        desde_el: piso || 'sin piso: todo el historial',
        caracteres_por_celda: 'los textos más largos se parten en filas con el mismo N.º de mensaje'
      },
      avisos,
      resumen: {
        mensajes: filas.filter((f) => f.type !== INTERNAL_NOTE_TYPE).length,
        notas_internas: filas.filter((f) => f.type === INTERNAL_NOTE_TYPE).length,
        filas: total,
        conversaciones: new Set(eventos.map((e) => e.contactId).filter(Boolean)).size,
        leads: new Set(eventos.map((e) => e.leadId).filter(Boolean)).size,
        sin_lead: sinLead
      }
    };
  }

  /**
   * Numera cada evento dentro de su lead y parte los textos que no caben en
   * una celda de Excel.
   *
   * El número es **por lead** y no por conversación: un lead puede tener su
   * `wa_id` escrito de dos formas, y dos numeraciones paralelas en la misma
   * hoja no se pueden leer de corrido. Los trozos de un texto partido
   * **comparten el número**, que es lo que permite ver que son el mismo mensaje
   * y no dos.
   *
   * El teléfono sale de la FICHA y no del `wa_id`: es el mismo valor que
   * publica «Ruta de leads», así que las dos hojas se pueden cruzar también por
   * ahí. Cuando no hay ficha se cae al `wa_id`, que es lo único que identifica
   * a ese contacto.
   */
  #numberAndSplit(eventos, { leads, stageOf }) {
    const filas = [];
    const contador = new Map();

    for (const evento of eventos) {
      const clave = evento.leadId ?? `sin-lead:${evento.contactId}`;
      const n = (contador.get(clave) || 0) + 1;
      contador.set(clave, n);

      const lead = evento.leadId ? leads.get(evento.leadId) : null;
      const etapa = lead ? stageOf(lead) : null;
      const base = {
        leadId: evento.leadId,
        phone: lead?.phone || evento.contactId || null,
        contactId: evento.contactId,
        adSourceId: evento.adSourceId,
        seq: n,
        at: evento.at,
        direction: directionLabel(evento.direction),
        sender: evento.sender,
        type: evento.type,
        channel: evento.channel,
        // La etapa en la que está el lead AL EXPORTAR, que es lo que pide la
        // columna: no es la etapa que tenía cuando escribió ese mensaje, y por
        // eso se repite igual en todas las filas del lead.
        stage: etapa?.label || (evento.leadId ? 'sin dato' : null)
      };

      for (const trozo of splitForCells(evento.text)) {
        filas.push({ ...base, text: trozo });
      }
    }
    return filas;
  }

  /** La respuesta vacía, con el sobre completo: un cero también se explica. */
  #empty({ piso, salto, avisos }) {
    return {
      rows: [],
      totalFilas: 0,
      filas: 0,
      offset: salto,
      limites: {
        filas_por_entrega: MAX_MESSAGE_ROWS,
        filas_en_el_libro_de_campanas: MESSAGES_IN_BOOK_LIMIT,
        desde_el: piso || 'sin piso: todo el historial'
      },
      avisos,
      resumen: { mensajes: 0, notas_internas: 0, filas: 0, conversaciones: 0, leads: 0, sin_lead: 0 }
    };
  }

  /**
   * El piso efectivo y el aviso de que recorta.
   *
   * Por defecto no hay piso: el alcance es todo el historial. Cuando el entorno
   * define uno —o el puente lo pide— se dice, porque devolver menos de lo
   * pedido sin avisar es el fallo que `bridgeContract.js` cierra: quien ve una
   * conversación que empieza a mitad tiene que poder saber por qué.
   */
  #resolveFloor(desde, avisos) {
    const pedido = desde ? String(desde).slice(0, 10) : null;
    const entorno = MESSAGE_TRAIL_FLOOR ? String(MESSAGE_TRAIL_FLOOR).slice(0, 10) : null;
    const piso = [pedido, entorno].filter(Boolean).sort().pop() || null;

    if (entorno && (!pedido || pedido < entorno)) {
      avisos.push(`Este entorno publica mensajes solo desde ${entorno} `
        + '(LEAD_MESSAGE_TRAIL_FROM): una conversación que arrancó antes sale cortada por arriba y '
        + 'no se la está viendo completa.');
    }
    return piso;
  }

  /**
   * Los leads y los dos índices con los que una conversación encuentra su
   * ficha.
   *
   * Son dos índices y no uno porque hay `wa_id` que **no son teléfonos** sino
   * ids de usuario de la empresa (`PE.2379096279586501`, el 40% de los
   * contactos de anuncio del período medido el 20/10/2026): ahí `phoneMatchKey`
   * devuelve null con razón, y la ficha que nace de esa conversación guarda ESE
   * texto en `phone`. Es el mismo par de caminos que `resolveWaIdForPhone()`.
   *
   * Y un teléfono puede tener más de una ficha (la misma persona que escribió y
   * además llenó un formulario). Acá gana el **id más bajo**, que es la ficha
   * más antigua: la conversación es de la persona, y colgarla de la ficha que
   * el equipo viene trabajando desde el principio es lo que hace que la hoja de
   * mensajes y la de "Ruta de leads" hablen del mismo lead. No se usa
   * `esMejorLead()` acá a propósito: esa pregunta («¿cuál de los gemelos es el
   * lead de verdad?») necesita el status y las etapas ganadoras, y acá lo único
   * que se decide es a qué fila pegarle un mensaje.
   */
  async #leadIndex(idsPedidos) {
    const query = db('leads').select('id', 'phone', 'status', 'sales_funnel_at');
    if (idsPedidos) query.whereIn('id', [...idsPedidos]);

    const filas = await query.orderBy('id', 'asc');
    const leads = new Map();
    const leadByExactPhone = new Map();
    const leadByKey = new Map();

    for (const lead of filas) {
      leads.set(lead.id, lead);
      const exacto = String(lead.phone || '').trim();
      if (exacto && !leadByExactPhone.has(exacto)) leadByExactPhone.set(exacto, lead.id);
      const key = phoneMatchKey(lead.phone);
      if (key && !leadByKey.has(key)) leadByKey.set(key, lead.id);
    }
    return { leads, leadByExactPhone, leadByKey };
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
   * de `received_at` — y es lo que permite decir «se entregaron 120.000 de
   * 240.000» en lugar de entregar una hoja que parece completa.
   *
   * Se leen los más ANTIGUOS primero y no los más nuevos: lo que se viene a
   * leer es cómo arranca una conversación («desde el primer mensaje»), así que
   * si algo tiene que faltar es el final y no el principio.
   */
  async #whatsappRows({ piso, hasta }) {
    const base = () => {
      const q = db('whatsapp_messages');
      if (piso) q.where('received_at', '>=', piso);
      if (hasta) q.andWhere('received_at', '<=', hasta);
      return q;
    };

    const [{ total }] = await base().count('* as total');
    const rows = await base()
      .select('wa_id', 'received_at', 'direction', 'message_type', 'body',
        'media_filename', 'sent_by', 'outbound_via', 'referral')
      .orderBy([{ column: 'received_at', order: 'asc' }, { column: 'id', order: 'asc' }])
      .limit(MAX_MESSAGE_ROWS);

    return { rows, total: Number(total) };
  }

  /**
   * Las notas internas de esos leads.
   *
   * Solo de los leads que se están publicando: la nota cuelga del lead, así que
   * sin lead no hay nota que mostrar. Es una consulta para todos y no una por
   * lead, como el resto de las lecturas agrupadas del exportable.
   */
  async #noteRows({ piso, hasta, leadIds }) {
    if (leadIds && !leadIds.length) return [];
    try {
      const query = db('lead_notes').select('lead_id', 'body', 'author_name', 'created_at');
      if (leadIds) query.whereIn('lead_id', leadIds);
      if (piso) query.andWhere('created_at', '>=', piso);
      if (hasta) query.andWhere('created_at', '<=', hasta);
      return await query.orderBy([{ column: 'created_at', order: 'asc' }, { column: 'id', order: 'asc' }]);
    } catch (error) {
      console.warn('⚠️ [Mensajes] No se pudieron leer las notas internas:', error.message);
      return [];
    }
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
      const query = db('page_messages').select('page_id', 'sender_id', 'received_at', 'text');
      if (piso) query.where('received_at', '>=', piso);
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
