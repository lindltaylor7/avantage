/**
 * El banco de horas libres: las reglas puras de cómo se juntan los horarios de
 * VARIOS closers en una sola lista y quién se queda con cada hora.
 *
 * Hasta el 30/11/2026 el bot agendaba contra UN asesor fijo, el del
 * `GOOGLE_BOOKING_ADVISOR_USER_ID` del `.env`: su horario semanal
 * (`advisor_availability`) cruzado con su Google Calendar era toda la agenda
 * que el CRM sabía ofrecer. Con un segundo closer eso falla de las dos maneras
 * posibles —las reuniones del equipo entero caen en el calendario de una sola
 * persona, y las horas libres del otro no existen para nadie— y ninguna de las
 * dos se ve en pantalla: el bot sigue ofreciendo horarios y agendando sin que
 * nada falle.
 *
 * Acá viven solo las reglas, sin base de datos y sin Google, para que se
 * puedan probar: quién puede recibir reuniones, cómo se funden las listas de
 * cada uno y a quién se le atribuye una hora que varios tienen libre. El
 * acceso a datos es de `bookingPoolService.js`.
 *
 * La decisión que ordena todo lo demás: **el lead ve horas, no personas.** La
 * lista que recibe por WhatsApp es la misma de siempre ("1) Mar, 2 dic, 10:00
 * a.m.") y nunca nombra al closer — de quién es el calendario es un asunto
 * interno, y preguntarle al contacto con quién quiere reunirse es un paso más
 * en el camino que más leads pierde. El closer viaja PEGADO al bloque
 * (`advisorUserId`) y de ahí lo lee el alta del evento.
 */

/**
 * Por qué un closer del banco no está aportando ni una hora.
 *
 * Son tres cosas distintas y se arreglan distinto: una la arregla el
 * administrador desde la pantalla, y las otras dos solo las puede arreglar el
 * closer mismo —nadie puede conectar el Google de otro ni pintarle su
 * horario—. De ahí que el motivo viaje a la pantalla en vez de que ahí
 * aparezca un "0 horas" sin explicación: lo que hay que saber es a quién
 * pedirle qué.
 */
export const BANK_BLOCKERS = {
  apagado: 'Está fuera del banco: Avan no le agenda reuniones.',
  sin_google: 'No tiene su Google Calendar conectado. Solo él puede conectarlo, desde "Mi Disponibilidad".',
  sin_horario: 'No pintó su horario semanal. Solo él puede pintarlo, desde "Mi Disponibilidad".'
};

/**
 * ¿Este closer puede recibir reuniones del bot, y si no, por qué?
 *
 * Las tres condiciones son necesarias y ninguna se puede suponer: sin conexión
 * con Google no hay dónde crear el evento (ni cómo saber qué tiene ocupado), y
 * sin horario semanal no hay ningún bloque candidato que cruzar — un closer
 * así no aporta horas aunque esté marcado en el banco.
 *
 * Devuelve el motivo y no un booleano por la misma razón que
 * `delivery_blocked_reason` en Entregables: la pantalla tiene que poder decir
 * qué falta, y la regla que decide y el texto que se lee no pueden salir de dos
 * sitios distintos.
 */
export function advisorBankStatus({ enabled = true, googleConnected = false, availabilityBlocks = 0 } = {}) {
  const blocked = !enabled ? 'apagado'
    : !googleConnected ? 'sin_google'
      : (Number(availabilityBlocks) || 0) === 0 ? 'sin_horario'
        : null;

  return {
    bookable: blocked === null,
    blocked_reason: blocked,
    blocked_label: blocked ? BANK_BLOCKERS[blocked] : null
  };
}

/**
 * De los closers que tienen ESTA hora libre, quién se la queda.
 *
 * Tres criterios, en orden, y el orden importa:
 *
 *  1. **El closer que ya venía atendiendo a este contacto**
 *     (`preferredAdvisorId`), si tiene la hora libre. Una reunión que se mueve
 *     no cambia de persona: el que ya habló con el lead es el que tiene el
 *     contexto, y repartir eso por carga sería ahorrarle media hora a un closer
 *     a costa de hacerle repetir todo al cliente.
 *  2. **El que menos reuniones tiene** en la ventana de agenda. Es lo que
 *     reparte de verdad: con un orden fijo, el closer nuevo no recibiría nada
 *     hasta que el primero se llene, que es justo lo que hay que evitar cuando
 *     entra alguien al equipo.
 *  3. **El orden del banco** y, al final, el id más bajo. No es un criterio de
 *     negocio: es lo que hace que la elección sea determinista. Sin un
 *     desempate estable, dos lecturas seguidas de la misma agenda podrían
 *     atribuir la misma hora a personas distintas, y entonces el bloque que el
 *     lead tiene en pantalla no sería el que se le reserva.
 *
 * La carga NO se va incrementando mientras se reparte la lista, a propósito:
 * de los tres o cuatro bloques que se ofrecen se reserva uno, y la atribución
 * se recalcula entera en la lectura siguiente contra la carga real. Fingir que
 * los cuatro se van a usar repartiría por una carga que no existe.
 */
export function pickAdvisorForSlot(candidateIds, { loadByAdvisor = new Map(), preferredAdvisorId = null, order = [] } = {}) {
  const ids = [...new Set((candidateIds || []).map(Number).filter(Number.isInteger))];
  if (ids.length === 0) return null;
  if (ids.length === 1) return ids[0];

  if (preferredAdvisorId && ids.includes(Number(preferredAdvisorId))) return Number(preferredAdvisorId);

  const load = (id) => Number(loadByAdvisor.get?.(id) ?? loadByAdvisor[id] ?? 0) || 0;
  const position = (id) => {
    const index = order.indexOf(id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };

  return [...ids].sort((a, b) => (load(a) - load(b)) || (position(a) - position(b)) || (a - b))[0];
}

/**
 * Funde los horarios libres de cada closer en UNA lista de horas, cada una con
 * el closer que se la queda.
 *
 * La misma hora libre para dos closers se ofrece **una sola vez**: el lead ve
 * horas, así que dos "Mar, 2 dic, 10:00 a.m." en una lista numerada no son dos
 * opciones, son un error de la lista. Lo que sí duplica el banco es la
 * CAPACIDAD: si un lead reserva las 10:00 con uno, el siguiente sigue viendo
 * las 10:00 libres, porque el otro las tiene — y eso es, en una frase, para qué
 * existe esto.
 *
 * `contributions` son los bloques ya calculados por closer
 * (`[{ advisorUserId, slots }]`): cada uno sale de su propio horario semanal
 * cruzado con su propio calendario, y eso es trabajo del servicio. Acá solo se
 * juntan. El orden de salida es cronológico, que es el único que el resto del
 * agendamiento entiende.
 */
export function mergeSlotBank(contributions = [], options = {}) {
  const byStart = new Map();

  for (const { advisorUserId, slots } of contributions) {
    const advisor = Number(advisorUserId);
    if (!Number.isInteger(advisor)) continue;
    for (const slot of slots || []) {
      if (!byStart.has(slot.startTime)) byStart.set(slot.startTime, { slot, candidates: [] });
      byStart.get(slot.startTime).candidates.push(advisor);
    }
  }

  const order = (options.order || []).map(Number);

  return [...byStart.values()]
    .map(({ slot, candidates }) => ({
      ...slot,
      advisorUserId: pickAdvisorForSlot(candidates, { ...options, order }),
      /*
       * Con quiénes MÁS se podía haber agendado esta hora. Lo usa la reserva
       * para no perder el bloque cuando el closer al que se le atribuyó se
       * ocupó entre que se ofreció y que el lead eligió: el lead se queda con
       * su hora y la reunión cambia de persona, que es lo contrario de lo que
       * pasaba con un solo asesor (perder la hora).
       */
      advisorCandidates: [...new Set(candidates)]
    }))
    .sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
}

/**
 * En qué calendario se crea el evento de este bloque.
 *
 * El closer viaja pegado al bloque desde que se ofreció, y se lee de ahí en vez
 * de volverse a resolver: resolverlo de nuevo al confirmar podría dar otra
 * persona (la carga cambió entre medio) y entonces la reunión no sería la que
 * el lead aceptó.
 *
 * El respaldo es para las sesiones a medio agendar que ya estaban abiertas
 * cuando esto se desplegó: sus bloques se guardaron sin `advisorUserId`, y
 * seguir adelante con el asesor de siempre es exactamente lo que habría pasado
 * sin este cambio. Sin ese respaldo, cada conversación en pleno agendamiento se
 * habría caído al desplegar.
 */
export function bookingAdvisorFor(slot, fallbackAdvisorId = null) {
  const fromSlot = Number(slot?.advisorUserId);
  if (Number.isInteger(fromSlot) && fromSlot > 0) return fromSlot;
  const fallback = Number(fallbackAdvisorId);
  return Number.isInteger(fallback) && fallback > 0 ? fallback : null;
}

/**
 * Los otros closers que también tenían libre este bloque, sin el que ya se
 * descartó. Es lo que recorre la reserva cuando el primero se ocupó.
 */
export function otherAdvisorsFor(slot, exceptAdvisorId = null) {
  const except = Number(exceptAdvisorId);
  return [...new Set((slot?.advisorCandidates || []).map(Number).filter(Number.isInteger))]
    .filter((id) => id !== except);
}
