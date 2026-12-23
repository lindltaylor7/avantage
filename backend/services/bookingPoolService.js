import { db } from '../db/connection.js';
import { MIN_BOOKING_LEAD_MINUTES } from './googleCalendarService.js';
import {
  advisorBankStatus,
  bookingAdvisorFor,
  mergeSlotBank,
  otherAdvisorsFor
} from './bookingPool.js';

/** Cuánto se aparta un bloque mientras se crea su evento en Google. */
const HOLD_MS = 60 * 1000;

/** `booking_advisors` todavía no existe en esta base. */
function missingTable(error) {
  return error?.code === 'ER_NO_SUCH_TABLE';
}

export const MIGRATION_PENDING = 'El banco de horas de los closers todavía no está creado en esta base de datos: '
  + 'falta aplicar la migración pendiente (npm run migrate) en el servidor.';

/**
 * El banco de horas libres de los closers: la mitad con base de datos y con
 * Google de lo que `bookingPool.js` decide.
 *
 * Expone **las mismas preguntas que `googleCalendarService` contestaba para un
 * asesor** —los próximos bloques libres, los de un día, los más cercanos a una
 * hora— pero para el banco entero y sin recibir un `userId`: eso es justamente
 * lo que el bot no tenía que saber. Cada bloque vuelve con el closer que se lo
 * queda pegado (`advisorUserId`), y de ahí lo lee el alta del evento.
 *
 * Las firmas se mantienen calcadas a propósito: el agendamiento del bot
 * pregunta por horarios en una veintena de sitios, y cualquier forma distinta
 * habría obligado a reescribir esa conversación entera —que es la parte del
 * sistema con más reglas ganadas a fuerza de leads perdidos— para cambiar de
 * dónde salen las horas.
 *
 * Tres decisiones del servicio:
 *
 *  - **Las consultas a Google van en paralelo.** Son una por closer (cada uno
 *    tiene su propio calendario y su propio token), así que en serie el tiempo
 *    de respuesta del bot crecería con cada persona que entre al equipo. En
 *    paralelo, el reloj sigue siendo el de una sola consulta.
 *  - **Un closer caído no apaga el banco.** Un token revocado, una cuota, un
 *    error de red: su error se anota y los demás siguen aportando sus horas.
 *    Con un `Promise.all` pelado, el closer que olvidó reconectar su Google
 *    dejaría al equipo entero sin agenda, que es peor que el problema que
 *    tiene él.
 *  - **No se cachea nada.** Guardar los huecos libres unos segundos ahorraría
 *    llamadas, pero las ofrecería después de que se ocuparan: una agenda
 *    cacheada es una reunión doble, y el bot ofrece horarios varias veces en la
 *    misma conversación.
 */
export class BookingPoolService {
  constructor({ googleCalendarService, availabilityService = null, fallbackAdvisorId = null } = {}) {
    this.google = googleCalendarService;
    this.availabilityService = availabilityService;
    /*
     * El asesor de siempre (`GOOGLE_BOOKING_ADVISOR_USER_ID`). Ya no decide
     * quién agenda —eso lo dice `booking_advisors`— y queda para una sola cosa:
     * las sesiones que estaban a medio agendar cuando esto se desplegó, cuyos
     * bloques se guardaron sin closer. Ver `bookingAdvisorFor()`.
     */
    this.fallbackAdvisorId = Number(fallbackAdvisorId) || null;
    // Bloques que se están reservando en este momento (ver `#hold`).
    this.holds = new Map();
  }

  isConfigured() {
    return !!this.google?.isConfigured?.();
  }

  /* ------------------------------ El banco -------------------------------- */

  /**
   * Los closers marcados en el banco, con lo que hace falta para saber si
   * aportan horas: si tienen su Google conectado y si pintaron su horario.
   *
   * Las dos comprobaciones son consultas agrupadas (una para las conexiones,
   * una para los horarios) y no una por persona: esto se pregunta en cada
   * ofrecimiento de horarios del bot.
   */
  async roster({ includeDisabled = false } = {}) {
    try {
      return await this.#rosterRows({ includeDisabled });
    } catch (error) {
      if (!missingTable(error)) throw error;
      /*
       * La migración no corrió en este entorno. El banco cae al asesor del
       * `.env`, que es EXACTAMENTE lo que el bot hacía antes de que el banco
       * existiera: así una base sin migrar sigue agendando en vez de dejar al
       * bot transfiriendo todos los leads a mano — el mismo criterio que las
       * rutas de `financeOptionService`, donde una tabla que falta no puede
       * tumbar la pantalla.
       */
      console.warn(`⚠️ [Banco de horas] ${MIGRATION_PENDING} Se usa el asesor de GOOGLE_BOOKING_ADVISOR_USER_ID (${this.fallbackAdvisorId}) mientras tanto.`);
      return this.fallbackAdvisorId ? this.#fallbackRoster() : [];
    }
  }

  /** El banco de un solo asesor con el que se vive sin la tabla. */
  async #fallbackRoster() {
    const usuario = await db('users').where({ id: this.fallbackAdvisorId }).first('id', 'name', 'email');
    if (!usuario) return [];
    const conectado = !!(await db('google_calendar_connections').where({ user_id: usuario.id }).first());
    const bloques = await db('advisor_availability').where({ user_id: usuario.id }).count({ total: '*' }).first();
    const availabilityBlocks = Number(bloques?.total) || 0;
    return [{
      bank_id: null,
      user_id: usuario.id,
      enabled: true,
      position: 0,
      created_at: null,
      name: usuario.name,
      email: usuario.email,
      added_by_name: null,
      google_connected: conectado,
      availability_blocks: availabilityBlocks,
      migration_pending: true,
      ...advisorBankStatus({ enabled: true, googleConnected: conectado, availabilityBlocks })
    }];
  }

  async #rosterRows({ includeDisabled = false } = {}) {
    const query = db('booking_advisors')
      .join('users', 'users.id', 'booking_advisors.user_id')
      .leftJoin('users as autor', 'autor.id', 'booking_advisors.added_by')
      .select(
        'booking_advisors.id as bank_id',
        'booking_advisors.user_id',
        'booking_advisors.enabled',
        'booking_advisors.position',
        'booking_advisors.created_at',
        'users.name',
        'users.email',
        'autor.name as added_by_name'
      )
      .orderBy(['booking_advisors.position', 'users.name']);

    if (!includeDisabled) query.where('booking_advisors.enabled', true);

    const rows = await query;
    if (rows.length === 0) return [];

    const ids = rows.map((row) => row.user_id);

    const conectados = new Set(await db('google_calendar_connections').whereIn('user_id', ids).pluck('user_id'));
    const horarios = await db('advisor_availability')
      .whereIn('user_id', ids)
      .groupBy('user_id')
      .select('user_id')
      .count({ bloques: '*' });
    const bloquesPorUsuario = new Map(horarios.map((fila) => [fila.user_id, Number(fila.bloques) || 0]));

    return rows.map((row) => {
      const estado = advisorBankStatus({
        enabled: !!row.enabled,
        googleConnected: conectados.has(row.user_id),
        availabilityBlocks: bloquesPorUsuario.get(row.user_id) || 0
      });
      return {
        ...row,
        enabled: !!row.enabled,
        google_connected: conectados.has(row.user_id),
        availability_blocks: bloquesPorUsuario.get(row.user_id) || 0,
        ...estado
      };
    });
  }

  /** Los closers del banco que de verdad pueden recibir una reunión ahora. */
  async bookableAdvisors() {
    return (await this.roster()).filter((asesor) => asesor.bookable);
  }

  /**
   * ¿Hay alguien en el banco que pueda recibir una reunión?
   *
   * Es la comprobación que `offerScheduling` hacía con
   * `getConnection(BOOKING_ADVISOR_USER_ID)`: sin esto el bot promete una
   * reunión y después no tiene dónde crearla.
   */
  async hasBookableAdvisor() {
    return (await this.bookableAdvisors()).length > 0;
  }

  /**
   * Cuántas reuniones tiene cada closer por delante, para repartir por carga.
   *
   * Se cuentan las que **no están canceladas** y que empiezan dentro de la
   * ventana de agenda: una reunión cancelada en Google no le ocupa la agenda a
   * nadie, y una de hace tres meses no dice nada sobre quién está más cargado
   * esta semana.
   */
  async loadByAdvisor({ days = 14 } = {}) {
    const now = new Date();
    const hasta = new Date(now.getTime() + days * 86400000);

    const filas = await db('scheduled_meetings')
      .whereNull('cancelled_at')
      .where('start_time', '>=', now)
      .where('start_time', '<', hasta)
      .groupBy('advisor_user_id')
      .select('advisor_user_id')
      .count({ total: '*' });

    return new Map(filas.map((fila) => [Number(fila.advisor_user_id), Number(fila.total) || 0]));
  }

  /**
   * El closer que ya venía atendiendo a este contacto, si sigue en el banco.
   *
   * Una reunión que se reprograma no cambia de persona: el que ya habló con el
   * lead es el que tiene el contexto. Se pregunta por la última reunión no
   * cancelada del contacto, que es el único rastro de eso que el CRM tiene
   * —`leads.closer_user_id` se sella al GANAR, así que en pleno agendamiento
   * todavía no existe—.
   */
  async preferredAdvisorFor(waId, bookableIds) {
    if (!waId) return null;
    const previa = await db('scheduled_meetings')
      .where({ wa_id: waId })
      .whereNull('cancelled_at')
      .orderBy('created_at', 'desc')
      .first('advisor_user_id');

    const id = Number(previa?.advisor_user_id) || null;
    return id && bookableIds.includes(id) ? id : null;
  }

  /* --------------------------- Horas del banco ---------------------------- */

  /**
   * Junta lo que cada closer contesta a la misma pregunta.
   *
   * El tope (`limit`) se le pide a cada uno y se vuelve a aplicar al final, y
   * eso no pierde nada: cada lista viene ordenada por el mismo criterio con el
   * que se recorta la fundida, así que el bloque que entraría en el tope global
   * está siempre dentro del tope de su propio closer.
   */
  async #bank(waId, limit, pedir) {
    const bookables = await this.bookableAdvisors();
    if (bookables.length === 0) return [];

    const ids = bookables.map((asesor) => asesor.user_id);

    const [contribuciones, carga, preferido] = await Promise.all([
      Promise.allSettled(ids.map((id) => pedir(id))),
      this.loadByAdvisor(),
      this.preferredAdvisorFor(waId, ids)
    ]);

    const aportes = [];
    contribuciones.forEach((resultado, index) => {
      if (resultado.status === 'fulfilled') {
        aportes.push({ advisorUserId: ids[index], slots: resultado.value || [] });
      } else {
        // El closer con el token caído no apaga el banco, pero tampoco pasa en
        // silencio: sus horas no se están ofreciendo y alguien tiene que poder
        // enterarse.
        console.warn(`⚠️ [Banco de horas] No se pudieron leer los horarios del closer ${ids[index]}: ${resultado.reason?.message || resultado.reason}`);
      }
    });

    const merged = mergeSlotBank(aportes, {
      loadByAdvisor: carga,
      preferredAdvisorId: preferido,
      order: ids
    });

    return typeof limit === 'number' ? merged.slice(0, limit) : merged;
  }

  /** Los próximos bloques libres del banco (ver `GoogleCalendarService`). */
  async getUpcomingFreeSlots({ days = 14, limit = 3, slotMinutes = 30, minLeadTimeMinutes = MIN_BOOKING_LEAD_MINUTES, waId = null } = {}) {
    return this.#bank(waId, limit, (userId) => this.google.getUpcomingFreeSlots(userId, { days, limit, slotMinutes, minLeadTimeMinutes }));
  }

  /** Los bloques libres del banco para UN día ("YYYY-MM-DD", hora de Lima). */
  async getFreeSlotsForDate(dateStr, { slotMinutes = 30, minLeadTimeMinutes = MIN_BOOKING_LEAD_MINUTES, limit = 3, nearTime = null, waId = null } = {}) {
    const slots = await this.#bank(waId, null, (userId) => this.google.getFreeSlotsForDate(userId, dateStr, { slotMinutes, minLeadTimeMinutes, limit, nearTime }));
    /*
     * Con una hora pedida, el orden de salida tiene que ser por cercanía a esa
     * hora y no cronológico: la fundida ordena por tiempo (es lo que el resto
     * del agendamiento espera), así que acá se vuelve a ordenar antes de
     * recortar — si no, "lo más cercano a las 7" sería "lo primero del día".
     */
    const ordenados = nearTime ? this.rankFreeSlots(slots, nearTime) : slots;
    return ordenados.slice(0, limit);
  }

  /** Los bloques del banco más cercanos a una hora del día ("HH:MM"). */
  async getFreeSlotsNearTime(preferredTime, { days = 14, limit = 3, slotMinutes = 30, minLeadTimeMinutes = MIN_BOOKING_LEAD_MINUTES, waId = null } = {}) {
    const slots = await this.#bank(waId, null, (userId) => this.google.getFreeSlotsNearTime(userId, preferredTime, { days, limit, slotMinutes, minLeadTimeMinutes }));
    return this.rankFreeSlots(slots, preferredTime).slice(0, limit);
  }

  /** Reordena por cercanía a una hora bloques ya formateados. */
  rankFreeSlots(slots, preferredTime) {
    return this.google.rankFreeSlots(slots || [], preferredTime);
  }

  /**
   * De unos bloques YA ofrecidos, los que alguien del banco sigue teniendo
   * libres. Es lo que se comprueba antes de volver a nombrarle un horario al
   * contacto: la lista vive en su sesión y puede tener horas o días.
   *
   * Cada bloque queda a nombre de un closer que lo tiene libre de verdad. Si a
   * un closer no se le puede preguntar, sus bloques se dan por buenos: la
   * reserva los vuelve a comprobar.
   */
  async filterStillFree(slots = []) {
    const candidatesOf = (slot) => {
      const assigned = bookingAdvisorFor(slot, this.fallbackAdvisorId);
      return [assigned, ...otherAdvisorsFor(slot, assigned)].filter(Boolean);
    };

    const free = new Map(); // closer → Set de inicios libres, o null si no se sabe
    await Promise.all([...new Set(slots.flatMap(candidatesOf))].map(async (userId) => {
      const blocks = slots
        .filter((slot) => candidatesOf(slot).includes(userId))
        .map((slot) => ({ start: new Date(slot.startTime), end: new Date(slot.endTime) }));
      try {
        const open = await this.google.filterOpenSlots(userId, blocks);
        free.set(userId, new Set(open.map((block) => block.start.getTime())));
      } catch (error) {
        console.warn(`⚠️ [Banco de horas] No se pudo revisar la agenda del closer ${userId}: ${error.message}`);
        free.set(userId, null);
      }
    }));

    return slots.flatMap((slot) => {
      const candidates = candidatesOf(slot);
      if (candidates.length === 0) return [slot];
      const start = new Date(slot.startTime).getTime();
      const available = candidates.filter((userId) => free.get(userId) === null || free.get(userId).has(start));
      return available.length ? [{ ...slot, advisorUserId: available[0], advisorCandidates: available }] : [];
    });
  }

  /* ----------------------------- La reserva ------------------------------- */

  /**
   * Aparta el bloque mientras se crea su evento. Entre comprobar que está
   * libre y que Google lo tenga escrito pasa un segundo, y dos contactos que
   * aceptan la misma hora en ese segundo la veían libre los dos. Vence solo:
   * después ya manda el evento. Devuelve false si lo apartó otro contacto.
   */
  #hold(userId, slot, waId) {
    const now = Date.now();
    for (const [key, hold] of this.holds) if (hold.until <= now) this.holds.delete(key);

    const key = `${userId}|${new Date(slot.startTime).getTime()}`;
    const current = this.holds.get(key);
    if (current && current.waId !== waId) return false;
    this.holds.set(key, { waId, until: now + HOLD_MS });
    return true;
  }

  /** Suelta el bloque cuando la reserva falló, para que se pueda volver a dar. */
  releaseHold(userId, slot) {
    this.holds.delete(`${userId}|${new Date(slot.startTime).getTime()}`);
  }

  /**
   * En qué calendario se crea el evento de este bloque, comprobado contra la
   * agenda real justo antes de reservar.
   *
   * Entre que se le ofrece una hora al lead y que la acepta pasan minutos, y en
   * esos minutos el closer al que se le atribuyó pudo ocuparse (otro lead la
   * reservó, o él mismo se puso algo en su calendario). Con un asesor único eso
   * terminaba en una reunión encima de otra: Google acepta dos eventos a la
   * misma hora sin decir nada.
   *
   * El banco permite lo contrario a perder la hora: **el lead se queda con su
   * horario y la reunión cambia de persona**, porque los demás closers que
   * también la tenían libre viajan con el bloque. Solo si ninguno la tiene
   * libre se devuelve `null`, y ahí sí hay que volver a ofrecer — reservarla de
   * todos modos sería prometerle al cliente una reunión que nadie va a atender.
   *
   * Un fallo al comprobar NO bloquea la reserva: la comprobación existe para
   * evitar una reunión doble, y si no se puede hacer, perder una reunión
   * confirmada es peor. Se sigue con el closer al que se le atribuyó.
   */
  async resolveAdvisorForBooking(slot, { waId = null } = {}) {
    const elegido = bookingAdvisorFor(slot, this.fallbackAdvisorId);
    if (!elegido) return { advisorUserId: null, advisorName: null, switched: false, reason: 'sin_banco' };

    const bloque = { start: new Date(slot.startTime), end: new Date(slot.endTime) };

    const sigueLibre = async (userId) => {
      try {
        const libres = await this.google.filterOpenSlots(userId, [bloque]);
        return libres.length > 0 && this.#hold(userId, slot, waId);
      } catch (error) {
        console.warn(`⚠️ [Banco de horas] No se pudo comprobar la agenda del closer ${userId} antes de reservar: ${error.message}`);
        return this.#hold(userId, slot, waId) ? null : false; // null: no se sabe
      }
    };

    const estado = await sigueLibre(elegido);
    if (estado !== false) return this.#booking(elegido, false);

    /*
     * Se ocupó. Los suplentes se recorren en el orden en que vinieron (el del
     * banco) y de uno en uno: lo normal es que el primero esté libre, y
     * preguntar por todos gastaría una llamada a Google por closer en el camino
     * más caliente del agendamiento.
     */
    for (const suplente of otherAdvisorsFor(slot, elegido)) {
      if ((await sigueLibre(suplente)) !== false) {
        console.warn(`ℹ️ [Banco de horas] El closer ${elegido} se ocupó a las ${slot.startTime}; la reunión va al ${suplente}.`);
        return this.#booking(suplente, true);
      }
    }

    return { advisorUserId: null, advisorName: null, switched: false, reason: 'ocupado' };
  }

  /**
   * El closer de la reserva con su nombre.
   *
   * El nombre no es un adorno: el aviso del panel por una reunión agendada le
   * suena en el teléfono a todo el equipo, y con varios closers un aviso que no
   * dice de quién es la reunión no le dice a nadie que se prepare. Es una
   * consulta por reserva —no por bloque ofrecido— y solo en el momento en que
   * ya se decidió el calendario.
   */
  async #booking(advisorUserId, switched) {
    const usuario = await db('users').where({ id: advisorUserId }).first('name');
    return { advisorUserId, advisorName: usuario?.name || null, switched, reason: null };
  }

  /* ------------------------------ Pantalla -------------------------------- */

  /**
   * El área comercial entera con quién está en el banco y qué le falta a cada
   * uno, para la pantalla que lo administra.
   *
   * Sale el equipo COMPLETO y no solo los del banco: la pregunta que se viene a
   * contestar es "¿por qué el closer nuevo no recibe reuniones?", y eso no se
   * puede contestar con una lista en la que todavía no está.
   *
   * `freeHours` son las horas que cada uno está aportando de verdad. Es una
   * llamada a Google por persona, así que se piden solo para los que pueden
   * recibir reuniones y un fallo deja el dato en `null` —"no se pudo
   * consultar"— en vez de un 0, que se leería como "no tiene horas libres".
   */
  async rosterForScreen({ team = [], days = 14, withHours = true } = {}) {
    const filas = await this.roster({ includeDisabled: true });
    const porUsuario = new Map(filas.map((fila) => [fila.user_id, fila]));
    const migrationPending = filas.some((fila) => fila.migration_pending);

    const ids = team.map((persona) => persona.id);
    const conectados = new Set(ids.length === 0 ? [] : await db('google_calendar_connections')
      .whereIn('user_id', ids)
      .pluck('user_id'));
    const horarios = ids.length === 0 ? [] : await db('advisor_availability')
      .whereIn('user_id', ids)
      .groupBy('user_id')
      .select('user_id')
      .count({ bloques: '*' });
    const bloquesPorUsuario = new Map(horarios.map((fila) => [fila.user_id, Number(fila.bloques) || 0]));

    const carga = await this.loadByAdvisor({ days });

    const miembros = team.map((persona) => {
      const fila = porUsuario.get(persona.id) || null;
      const estado = advisorBankStatus({
        enabled: fila ? fila.enabled : false,
        googleConnected: conectados.has(persona.id),
        availabilityBlocks: bloquesPorUsuario.get(persona.id) || 0
      });
      return {
        user_id: persona.id,
        name: persona.name,
        email: persona.email,
        role_name: persona.role_name || null,
        avatar_url: persona.avatar_url || null,
        in_bank: !!fila,
        enabled: fila ? fila.enabled : false,
        position: fila ? fila.position : null,
        added_by_name: fila ? fila.added_by_name : null,
        google_connected: conectados.has(persona.id),
        availability_blocks: bloquesPorUsuario.get(persona.id) || 0,
        upcoming_meetings: carga.get(persona.id) || 0,
        free_hours: null,
        ...estado
      };
    });

    if (withHours) {
      const consultables = miembros.filter((miembro) => miembro.bookable);
      const horas = await Promise.allSettled(consultables.map((miembro) => this.google.getUpcomingFreeSlots(
        miembro.user_id,
        { days, limit: 500 }
      )));
      consultables.forEach((miembro, index) => {
        const resultado = horas[index];
        // Los bloques son de media hora: lo que la pantalla muestra son horas.
        if (resultado.status === 'fulfilled') miembro.free_hours = (resultado.value || []).length / 2;
        else miembro.free_hours = null;
      });
    }

    /*
     * Sin la tabla, el banco es el asesor del `.env` y la pantalla no puede
     * ofrecer casillas que no se van a poder guardar: lo dice y manda a correr
     * la migración, en vez de devolver el SQL crudo («Table 'x.booking_advisors'
     * doesn't exist»), que no le dice a nadie qué hacer.
     */
    return migrationPending ? { members: miembros, migrationPending: MIGRATION_PENDING } : { members: miembros };
  }

  /**
   * Reemplaza el banco por la lista de closers recibida (guardado tipo "foto
   * completa", igual que el horario semanal: la pantalla es una lista de
   * casillas y un diff incremental sería más difícil de predecir que de
   * escribir).
   *
   * Quien queda fuera se **borra** de la tabla en vez de apagarse: el
   * interruptor `enabled` es para una ausencia temporal, y mezclar los dos
   * significados dejaría filas apagadas que nadie sabría si son "lo saqué" o
   * "volvió el lunes". El orden de llegada ES el orden del banco, que es el
   * desempate del reparto.
   *
   * No comprueba que cada uno tenga su Google conectado: eso solo lo puede
   * arreglar él, y no dejar entrar al banco a quien todavía no lo conectó
   * obligaría a volver a esta pantalla después — la pantalla lo marca y el
   * banco simplemente no le ofrece horas hasta que lo haga.
   */
  async setRoster(userIds, { actor = null } = {}) {
    const ids = [...new Set((userIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];

    try {
      await this.#writeRoster(ids, actor);
    } catch (error) {
      if (!missingTable(error)) throw error;
      // Guardar sin tabla no es un error del que marcó las casillas: es una
      // migración que falta en el servidor, y el mensaje tiene que decir eso.
      const pendiente = new Error(MIGRATION_PENDING);
      pendiente.status = 503;
      throw pendiente;
    }

    return this.roster({ includeDisabled: true });
  }

  async #writeRoster(ids, actor) {
    await db.transaction(async (trx) => {
      if (ids.length === 0) {
        await trx('booking_advisors').del();
        return;
      }

      await trx('booking_advisors').whereNotIn('user_id', ids).del();

      const existentes = new Set(await trx('booking_advisors').whereIn('user_id', ids).pluck('user_id'));

      for (const [position, userId] of ids.entries()) {
        if (existentes.has(userId)) {
          await trx('booking_advisors').where({ user_id: userId }).update({
            position,
            enabled: true,
            updated_at: trx.fn.now()
          });
        } else {
          await trx('booking_advisors').insert({
            user_id: userId,
            position,
            enabled: true,
            added_by: actor?.id || null
          });
        }
      }
    });
  }
}
