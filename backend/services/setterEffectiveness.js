import { ratio } from './reportPeriod.js';

/**
 * Efectividad de un setter: un puntaje de 0 a 100 armado SOLO con lo que el
 * panel ya guarda, y que se puede desarmar lead por lead.
 *
 * Tres decisiones sostienen el módulo:
 *
 * 1. **El puntaje se calcula a partir del veredicto de cada lead y no de las
 *    cifras ya sumadas.** Cada componente contesta, para UN lead, si cuenta a
 *    favor (`hit`), en contra (`miss`) o si no entra en el denominador
 *    (`excluded`, con su motivo). El puntaje suma esos veredictos y la
 *    trazabilidad de la pantalla muestra esos MISMOS veredictos: con dos
 *    cálculos —uno para la cifra y otro para el detalle— bastaría corregir uno
 *    para que el detalle deje de explicar la cifra, que es el único motivo por
 *    el que existe.
 *
 * 2. **Solo mide el trabajo del setter.** Contactar, contestar rápido,
 *    calificar, conseguir la reunión, que esa reunión ocurra y no dejar enfriar
 *    la cartera. El cierre NO entra: es del closer, y un setter con reuniones
 *    excelentes que un closer no cierra no es un setter inefectivo. El cierre
 *    sigue en la tabla comparativa del reporte, como contexto.
 *
 * 3. **Lo que nadie registró no se cuenta como fracaso.** Una reunión sin
 *    asistencia registrada se EXCLUYE de la asistencia en vez de contarse como
 *    ausencia (el vacío es «nadie lo anotó», igual que en `leads.qualified`),
 *    y un componente sin un solo lead en su denominador no participa: su peso
 *    se reparte entre los que sí tienen datos y `weightCovered` dice cuánto del
 *    modelo se pudo medir. Un puntaje bajo tiene que significar trabajo que no
 *    se hizo, no registro que falta.
 *
 * Los pesos están en el código y no en una tabla: cambiarlos cambia qué
 * significa el puntaje de TODOS los meses, y una perilla en la pantalla haría
 * que el mismo mes diga cifras distintas según quién la tocó último.
 */

/**
 * «Rápido» es hasta 15 minutos. Coincide a propósito con el borde del tramo
 * «5 a 15 min» de `RESPONSE_BUCKETS`, así la cifra se puede comprobar contra la
 * barra de tramos de la misma pantalla.
 */
export const FAST_RESPONSE_MIN = 15;

/**
 * Por debajo de esta cantidad de leads el puntaje se publica pero marcado: con
 * tres leads, uno solo mueve un componente 33 puntos.
 */
export const MIN_SAMPLE = 5;

const hit = (reason) => ({ result: 'hit', reason });
const miss = (reason) => ({ result: 'miss', reason });
const excluded = (reason) => ({ result: 'excluded', reason });

const minutesText = (m) => (m < 1 ? `${Math.round(m * 60)} s` : `${Math.round(m * 10) / 10} min`);

/**
 * Los componentes del puntaje. `source` nombra las columnas de las que sale el
 * dato —es lo que la pantalla muestra como «de dónde sale»— y `outcome` decide
 * el veredicto de un lead a partir de sus hechos (`leadFacts()` en
 * `setterReportService.js`).
 */
export const EFFECTIVENESS_COMPONENTS = [
  {
    key: 'contact',
    label: 'Contacto',
    weight: 20,
    question: '¿A cuántos de sus leads alguien les contestó?',
    formula: 'Leads con primera respuesta ÷ leads atribuidos',
    source: 'leads.first_response_at',
    outcome: (f) => (f.responseMin === null
      ? miss('Sin ninguna respuesta registrada')
      : hit(`Contestado a los ${minutesText(f.responseMin)}`))
  },
  {
    key: 'speed',
    label: 'Rapidez',
    weight: 15,
    question: `De los contestados, ¿cuántos en ${FAST_RESPONSE_MIN} minutos o menos?`,
    formula: `Contestados en ≤ ${FAST_RESPONSE_MIN} min ÷ leads contestados`,
    source: 'leads.created_at → leads.first_response_at',
    outcome: (f) => {
      if (f.responseMin === null) return excluded('No se le contestó (cuenta en Contacto)');
      return f.responseMin <= FAST_RESPONSE_MIN
        ? hit(`Contestado a los ${minutesText(f.responseMin)}`)
        : miss(`Contestado a los ${minutesText(f.responseMin)}`);
    }
  },
  {
    key: 'qualification',
    label: 'Calificación',
    weight: 10,
    question: '¿Sobre cuántos de sus leads se pronunció (Sí o No)?',
    formula: 'Leads calificados Sí o No ÷ leads atribuidos',
    source: 'leads.qualified',
    outcome: (f) => {
      if (f.qualified === null || f.qualified === undefined) return miss('Sin calificar');
      return hit(f.qualified ? 'Calificado: Sí' : 'Calificado: No');
    }
  },
  {
    key: 'meeting',
    label: 'Reunión',
    weight: 25,
    question: '¿Cuántos de sus leads tienen una reunión en pie?',
    formula: 'Leads con reunión no cancelada ÷ leads atribuidos',
    source: 'scheduled_meetings (lead_id, cancelled_at)',
    outcome: (f) => {
      if (f.activeMeetings > 0) return hit(f.activeMeetings === 1 ? '1 reunión en pie' : `${f.activeMeetings} reuniones en pie`);
      if (f.cancelledMeetings > 0) return miss('Su reunión se canceló en Google');
      if (f.appointmentWithoutMeeting) return miss('En «cita agendada» sin reunión cargada');
      return miss('Sin reunión');
    }
  },
  {
    key: 'attendance',
    label: 'Asistencia',
    weight: 20,
    question: 'De las reuniones con desenlace registrado, ¿en cuántas el lead se presentó?',
    formula: 'Leads con reunión asistida ÷ leads con reunión y asistencia registrada',
    source: 'scheduled_meetings.attendance',
    outcome: (f) => {
      if (!(f.activeMeetings > 0)) return excluded('Sin reunión (cuenta en Reunión)');
      if (f.attended) return hit('Asistió');
      if (f.attendanceUnknown) return excluded('Asistencia sin registrar');
      return miss('No asistió');
    }
  },
  {
    key: 'freshness',
    label: 'Cartera al día',
    weight: 10,
    question: 'De sus leads abiertos, ¿cuántos se movieron en la última semana?',
    formula: 'Leads abiertos con movimiento reciente ÷ leads abiertos',
    source: 'lead_stage_changes.created_at (o leads.created_at si nunca se movió)',
    outcome: (f) => {
      if (!f.open) return excluded(f.won ? 'Ganado: ya no está abierto' : 'Perdido: ya no está abierto');
      const dias = f.idleDays === null ? null : String(f.idleDays).replace('.', ',');
      return f.stale
        ? miss(`Abierto y quieto hace ${dias} días`)
        : hit(dias === null ? 'Abierto y con movimiento' : `Último movimiento hace ${dias} días`);
    }
  }
];

const BY_KEY = new Map(EFFECTIVENESS_COMPONENTS.map((c) => [c.key, c]));
const TOTAL_WEIGHT = EFFECTIVENESS_COMPONENTS.reduce((n, c) => n + c.weight, 0);

/** El modelo tal como lo lee la pantalla: sin las funciones. */
export function describeModel() {
  return {
    components: EFFECTIVENESS_COMPONENTS.map(({ key, label, weight, question, formula, source }) => ({
      key, label, weight, question, formula, source
    })),
    totalWeight: TOTAL_WEIGHT,
    fastResponseMin: FAST_RESPONSE_MIN,
    minSample: MIN_SAMPLE
  };
}

/** El veredicto de cada componente para UN lead. Es lo que muestra la trazabilidad. */
export function leadOutcomes(facts) {
  return Object.fromEntries(EFFECTIVENESS_COMPONENTS.map((c) => [c.key, c.outcome(facts)]));
}

/**
 * El puntaje de un conjunto de leads, con cada componente desarmado en
 * numerador, denominador y excluidos.
 *
 * `score` es el promedio ponderado de las tasas de los componentes que tienen
 * denominador, con los pesos re-normalizados entre ellos; `null` si ninguno lo
 * tiene. La contribución de cada componente (`points`) suma exactamente el
 * puntaje —salvo el redondeo—, así que la pantalla puede mostrar de dónde sale
 * cada punto.
 */
export function scoreEffectiveness(factsList) {
  const counts = new Map(EFFECTIVENESS_COMPONENTS.map((c) => [c.key, { hits: 0, misses: 0, excluded: 0 }]));
  for (const facts of factsList) {
    for (const [key, { result }] of Object.entries(leadOutcomes(facts))) {
      const entry = counts.get(key);
      if (result === 'hit') entry.hits += 1;
      else if (result === 'miss') entry.misses += 1;
      else entry.excluded += 1;
    }
  }

  const medidos = EFFECTIVENESS_COMPONENTS.filter((c) => {
    const { hits, misses } = counts.get(c.key);
    return hits + misses > 0;
  });
  const weightCovered = medidos.reduce((n, c) => n + c.weight, 0);

  let raw = 0;
  const components = EFFECTIVENESS_COMPONENTS.map((c) => {
    const { hits, misses, excluded: fuera } = counts.get(c.key);
    const denominator = hits + misses;
    const rate = ratio(hits, denominator);
    const effectiveWeight = denominator > 0 && weightCovered > 0 ? c.weight / weightCovered : 0;
    const points = denominator > 0 ? (hits / denominator) * effectiveWeight * 100 : null;
    if (points !== null) raw += points;
    return {
      key: c.key,
      weight: c.weight,
      numerator: hits,
      denominator,
      excluded: fuera,
      rate,
      points: points === null ? null : Math.round(points * 10) / 10
    };
  });

  return {
    score: weightCovered > 0 ? Math.round(raw * 10) / 10 : null,
    leads: factsList.length,
    lowSample: factsList.length < MIN_SAMPLE,
    weightCovered,
    totalWeight: TOTAL_WEIGHT,
    components
  };
}

export function componentByKey(key) {
  return BY_KEY.get(key) || null;
}
