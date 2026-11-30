import { isLostStatus } from './salesFunnelStage.js';

/**
 * POR QUÉ se perdió un lead.
 *
 * Es la otra mitad de `lossStage.js`, que contesta DÓNDE se perdió (la etapa
 * «Perdido» del Funnel de Ventas o «No Califica / Sin Resp.» del Setter Funnel)
 * y que ya dejaba dicho que el motivo iba a llegar: «ese dato no existe todavía
 * en ninguna columna, así que no se puede derivar sin inventarlo». Esto es esa
 * columna.
 *
 * Las dos preguntas son **independientes a propósito** y se cuentan cruzadas:
 * el mismo motivo aparece en los dos tableros —un «precio elevado» en el setter
 * es un contacto que preguntó cuánto cuesta y se fue, y en ventas es una
 * propuesta que se presentó y no cerró— y son cosas distintas que se arreglan
 * distinto. Por eso el paso no se deduce del motivo ni al revés.
 *
 * **Catálogo cerrado y no texto libre.** De esto cuelga poder contar por qué se
 * pierden los leads de cada anuncio, y con un campo libre el mismo motivo se
 * escribe de cinco maneras ("caro", "muy caro", "precio", "no le alcanzaba") y
 * no se puede sumar ninguna. Es la misma razón por la que la situación de tesis
 * del bot se reduce a `THESIS_SITUATIONS` en vez de guardar lo que diga el
 * contacto.
 */

/** Los motivos, en el orden en que se ofrecen. */
export const LOSS_REASONS = ['precio_elevado', 'clic_por_error', 'largo_plazo', 'no_interesado_ahora'];

/**
 * Cómo se llama cada motivo.
 *
 * `label` es el nombre completo (la ficha, los reportes, el exportable) y
 * `short` el que entra en la tarjeta del tablero, que mide 52 px de alto y
 * comparte renglón con la fecha. Los dos se escriben acá y no uno en cada
 * pantalla: son el mismo motivo, y con una copia por sitio el mismo lead
 * terminaría diciendo dos cosas según desde dónde se lo mire.
 */
export const LOSS_REASON_META = {
  precio_elevado: {
    label: 'Precio elevado',
    short: 'Precio',
    icon: '💸',
    hint: 'Le interesó pero el precio quedó fuera de lo que puede pagar.'
  },
  clic_por_error: {
    label: 'Clic por error',
    short: 'Clic error',
    icon: '👆',
    hint: 'Entró sin querer al anuncio: nunca hubo intención de contratar.'
  },
  largo_plazo: {
    label: 'Largo plazo',
    short: 'Largo plazo',
    icon: '🕰️',
    hint: 'Necesita el servicio más adelante (el próximo ciclo, el otro semestre).'
  },
  no_interesado_ahora: {
    label: 'No interesado ahora',
    short: 'No interesado',
    icon: '🙅',
    hint: 'Hoy no le interesa, sin una fecha en la que vaya a interesarle.'
  }
};

/** Etiqueta larga de un motivo, o `null` si no es uno del catálogo. */
export function lossReasonLabel(value) {
  return LOSS_REASON_META[value]?.label || null;
}

/**
 * Normaliza lo que llega de la pantalla: un motivo del catálogo, o `null`.
 *
 * `null` **es un valor** y no "falta el dato": es "nadie registró por qué se
 * perdió", que separa al lead que nadie revisó del que alguien revisó y
 * explicó. Es la misma decisión que los tres estados de `leads.qualified` y de
 * la asistencia a la reunión, y por la misma razón: un valor por defecto
 * —cualquiera de los cuatro— haría que el motivo más común fuera el que nadie
 * eligió, y entonces la columna no serviría para decidir nada.
 */
export function normalizeLossReason(value) {
  if (value === null || value === undefined || value === '') return null;
  const key = String(value).trim();
  return LOSS_REASONS.includes(key) ? key : undefined; // undefined = no es del catálogo
}

/**
 * ¿Un lead en esta etapa puede tener motivo de pérdida?
 *
 * Solo los dos desenlaces de pérdida (`LOST_STATUSES`: «Perdido» de Ventas y
 * «No Califica / Sin Resp.» del setter). Un motivo colgado de un lead que sigue
 * en juego es un juicio sobre algo que no pasó, y de los dos tableros se
 * cuentan los motivos **sobre los leads perdidos**: una fila fuera de ese
 * conjunto rompe la única propiedad con la que el desglose se puede comprobar
 * (los cuatro motivos más «sin motivo» suman los leads perdidos).
 *
 * Es la misma pareja que `meeting_quality` y `attendance`: la calidad solo
 * existe sobre una reunión que ocurrió, y salir de «asistió» borra la banda.
 */
export function acceptsLossReason(status) {
  return isLostStatus(status);
}

/**
 * Cuenta los motivos de una lista de leads perdidos.
 *
 * Devuelve siempre las cuatro claves más `sin_motivo`, y su suma es el total de
 * leads recibidos: el «sin motivo» se publica **siempre** y no se omite cuando
 * es cero, porque una tasa de motivos que no dice cuántos faltan se lee como
 * completa — el mismo cuidado que `meetingQualityUnset` en el reporte de
 * reuniones.
 */
export function tallyLossReasons(reasons) {
  const out = { sin_motivo: 0 };
  for (const key of LOSS_REASONS) out[key] = 0;
  for (const reason of reasons) {
    if (reason && reason in out) out[reason] += 1;
    else out.sin_motivo += 1;
  }
  return out;
}
