/**
 * El embudo del bot: reglas puras. Qué hito marca cada cosa que hace el bot,
 * cómo se cuenta el recorrido y a quién hay que atender hoy.
 *
 * La base se toca en `botFunnelService.js`.
 */

/**
 * Los pasos, en el orden en que se recorren. `column` es dónde queda la hora.
 *
 * La asistencia a la reunión NO es un paso: su vacío significa "nadie lo
 * registró" y no "no vino", así que como paso mostraría un precipicio donde
 * solo falta registro (misma decisión que `leadTraceability.js`).
 */
export const FUNNEL_STEPS = [
  { key: 'inicio', column: 'started_at', label: 'Escribió al bot' },
  { key: 'respondio', column: 'replied_at', label: 'Volvió a responder' },
  { key: 'perfil', column: 'profiled_at', label: 'Dio carrera y universidad' },
  { key: 'horarios', column: 'offered_at', label: 'Vio horarios' },
  { key: 'eligio', column: 'picked_at', label: 'Eligió un horario' },
  { key: 'reservo', column: 'booked_at', label: 'Reservó la reunión' }
];

/** Entrada de la bitácora → columna del hito. */
const MILESTONE_BY_ACTIVITY = {
  slot_picked_directly: 'picked_at',
  exact_time_booked: 'picked_at',
  booking_confirmation_asked: 'picked_at',
  booking_confirmed: 'picked_at',
  late_confirmation_recovered: 'picked_at',
  // El recordatorio de inactividad nombra un horario concreto: lo vio, no lo eligió.
  inactivity_nudge_slot_offer: 'offered_at',
  meeting_confirmed: 'booked_at',
  // La anota `handOffToAdvisor()` siempre, haya o no servicio de derivaciones.
  scheduling_offer_skipped: 'handed_off_at'
};

const CLOSED_BY_ACTIVITY = {
  lead_not_interested: 'no_interesado',
  lead_disqualified: 'no_califica',
  lead_postponed: 'pospuesto',
  lead_parked_until: 'pospuesto'
};

export function milestoneTypes() {
  return [...Object.keys(MILESTONE_BY_ACTIVITY), ...Object.keys(CLOSED_BY_ACTIVITY),
    'closed_conversation_reopened', 'llm_response'];
}

/**
 * Lo que una entrada de la bitácora cambia en la conversación, o null.
 * `stamp` = hora de la primera vez; `set` = se escribe siempre; `bump` = suma 1.
 */
export function changesFromActivity(entry = {}) {
  const column = MILESTONE_BY_ACTIVITY[entry.type];
  if (column) return { stamp: [column] };

  const reason = CLOSED_BY_ACTIVITY[entry.type];
  if (reason) return { stamp: ['closed_at'], set: { closed_reason: reason } };

  if (entry.type === 'closed_conversation_reopened') return { set: { closed_at: null, closed_reason: null } };
  if (entry.type === 'llm_response') return { bump: entry.source === 'fallback' ? 'fallback_turns' : 'llm_turns' };
  return null;
}

/**
 * Lo que se lee de un guardado de la sesión. Se cuelga de `updateSession()`
 * porque los horarios se muestran desde una docena de sitios y todos pasan por
 * ahí: puesto en cada uno, el próximo se olvida.
 */
export function changesFromSession(data = {}) {
  const stamp = [];
  if (data.status === 'scheduling_time') stamp.push('offered_at');
  const answers = parseAnswers(data.answers);
  if (answers.field && answers.university) stamp.push('profiled_at');
  return stamp.length ? { stamp } : null;
}

export function parseAnswers(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value) || {};
  } catch {
    return {};
  }
}

/**
 * El paso más lejos que llegó. Es un MÁXIMO y no el primer hito que falta:
 * quien eligió horario sin dar su universidad igual pasó por los anteriores, y
 * cortarlo ahí daría un embudo que se ensancha hacia abajo.
 */
export function furthestStep(conversation) {
  for (let i = FUNNEL_STEPS.length - 1; i > 0; i -= 1) {
    if (conversation[FUNNEL_STEPS[i].column]) return i;
  }
  return 0;
}

export function percent(part, total) {
  return total ? Math.round((part / total) * 1000) / 10 : null;
}

/**
 * `reached` es acumulativo; los que se quedaron en cada paso son excluyentes
 * (cada conversación en UNO), así que su suma más las reservas es el total.
 */
export function summariseFunnel(conversations = []) {
  const total = conversations.length;
  const steps = FUNNEL_STEPS.map(({ key, label }) => ({
    key, label, reached: 0, stopped: 0, handedOff: 0, closed: 0
  }));
  const last = steps.length - 1;

  for (const conversation of conversations) {
    const furthest = furthestStep(conversation);
    for (let i = 0; i <= furthest; i += 1) steps[i].reached += 1;
    if (furthest === last) continue;
    if (conversation.handed_off_at) steps[furthest].handedOff += 1;
    else if (conversation.closed_at) steps[furthest].closed += 1;
    else steps[furthest].stopped += 1;
  }

  steps.forEach((step, i) => {
    step.ofTotal = percent(step.reached, total);
    step.ofPrevious = i === 0 ? null : percent(step.reached, steps[i - 1].reached);
    step.lost = i === last ? 0 : step.reached - steps[i + 1].reached;
  });

  // Dónde se cae más gente, en personas y no en porcentaje: perder 1 de 2 es
  // el 50% y no es lo que hay que arreglar primero.
  const worst = steps.slice(0, -1).reduce((a, b) => (b.lost > (a?.lost || 0) ? b : a), null);

  return {
    total,
    booked: steps[last].reached,
    bookingRate: percent(steps[last].reached, total),
    steps,
    biggestDrop: worst ? { from: worst.key, to: steps[steps.indexOf(worst) + 1].key, lost: worst.lost } : null
  };
}

/** Las reservas de quienes preguntaron el precio contra las del resto. */
export function priceSplit(conversations = []) {
  const group = (rows) => ({
    total: rows.length,
    booked: rows.filter((c) => c.booked_at).length,
    rate: percent(rows.filter((c) => c.booked_at).length, rows.length)
  });
  return {
    asked: group(conversations.filter((c) => c.price_asked_at)),
    rest: group(conversations.filter((c) => !c.price_asked_at))
  };
}

export function llmHealth(conversations = []) {
  const llm = conversations.reduce((sum, c) => sum + Number(c.llm_turns || 0), 0);
  const fallback = conversations.reduce((sum, c) => sum + Number(c.fallback_turns || 0), 0);
  return { llm, fallback, total: llm + fallback, fallbackRate: percent(fallback, llm + fallback) };
}

/** Las listas de "para atender hoy", de lo más urgente a lo menos. */
export const TODO_LISTS = [
  { key: 'sin_respuesta', label: 'Escribió y nadie le respondió' },
  { key: 'espera_asesor', label: 'Espera a un asesor' },
  { key: 'vio_horarios', label: 'Vio horarios y no reservó' },
  { key: 'pregunto_precio', label: 'Preguntó el precio y no agendó' }
];

/**
 * En qué lista va un contacto, o null. Cada uno sale UNA vez, en lo más
 * urgente: repetido en tres listas, dos personas le escriben a la vez.
 *
 * Tener reunión saca de todas menos de la primera: alguien con cita que
 * escribe y no recibe respuesta es justo a quien no hay que perder.
 */
export function todoListFor({ unanswered, waitingAdvisor, hasMeeting, discarded, sawSlots, askedPrice }) {
  if (unanswered) return 'sin_respuesta';
  if (hasMeeting || discarded) return null;
  if (waitingAdvisor) return 'espera_asesor';
  if (sawSlots) return 'vio_horarios';
  if (askedPrice) return 'pregunto_precio';
  return null;
}

/** ¿Todavía se le puede escribir texto libre? (ventana de 24 h de WhatsApp) */
export function windowOpen(lastInboundAt, now = Date.now()) {
  if (!lastInboundAt) return false;
  return now - new Date(lastInboundAt).getTime() < 24 * 60 * 60 * 1000;
}
