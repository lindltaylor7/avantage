/**
 * Por qué se perdió un lead, del lado de la pantalla.
 *
 * Es el espejo de `backend/services/lossReason.js` —la misma lista, las mismas
 * etiquetas y los mismos nombres cortos— y existe porque el navegador no puede
 * importar del backend. Lo que lo mantiene honesto es
 * `backend/services/__tests__/lossReason.test.js`, que compara los dos
 * archivos: sin esa prueba, agregar un motivo de un solo lado deja la pantalla
 * ofreciendo algo que el servidor rechaza, o al revés, un motivo guardado que
 * la tarjeta no sabe nombrar. Es el mismo arreglo (y la misma razón) que
 * `src/leadRouting.js` y `src/salesFunnelStage.js`.
 *
 * El `tone` es solo de acá: es cómo se pinta la píldora, no parte del dominio.
 * Cada motivo tiene su tinte para poder barrer con la vista una columna de
 * doscientas tarjetas, pero **la palabra va siempre escrita**: el ámbar y el
 * rosa son el mismo color con deuteranopía, y de esta marca depende qué se
 * decide sobre un anuncio.
 */

export const LOSS_REASONS = ['precio_elevado', 'clic_por_error', 'largo_plazo', 'no_interesado_ahora'];

export const LOSS_REASON_META = {
  precio_elevado: {
    label: 'Precio elevado',
    short: 'Precio',
    icon: '💸',
    tone: 'amber',
    hint: 'Le interesó pero el precio quedó fuera de lo que puede pagar.'
  },
  clic_por_error: {
    label: 'Clic por error',
    short: 'Clic error',
    icon: '👆',
    tone: 'slate',
    hint: 'Entró sin querer al anuncio: nunca hubo intención de contratar.'
  },
  largo_plazo: {
    label: 'Largo plazo',
    short: 'Largo plazo',
    icon: '🕰️',
    tone: 'blue',
    hint: 'Necesita el servicio más adelante (el próximo ciclo, el otro semestre).'
  },
  no_interesado_ahora: {
    label: 'No interesado ahora',
    short: 'No interesado',
    icon: '🙅',
    tone: 'rose',
    hint: 'Hoy no le interesa, sin una fecha en la que vaya a interesarle.'
  }
};

/** Las opciones en el orden en que se ofrecen, listas para pintar el menú. */
export const LOSS_REASON_OPTIONS = LOSS_REASONS.map((key) => ({ key, ...LOSS_REASON_META[key] }));

/** Cómo se llama un motivo guardado, o `null` si la tarjeta no debe decir nada. */
export function lossReasonLabel(value) {
  return LOSS_REASON_META[value]?.label || null;
}

/**
 * Los dos desenlaces de pérdida: «Perdido» del Funnel de Ventas y «No Califica
 * / Sin Resp.» del Setter Funnel. Espejo de `LOST_STATUSES` del backend, que el
 * test compara.
 */
export const LOST_STATUSES = ['descartado', 'perdido'];

/**
 * ¿Este lead admite motivo de pérdida?
 *
 * La misma pregunta que el servidor contesta con `acceptsLossReason()`, y se
 * hace en un solo sitio de este lado: la tarjeta decide con ella si ofrece el
 * motivo, y si la pantalla y el servidor no dijeran lo mismo, el botón
 * ofrecería algo que la ruta rechaza con 409.
 */
export function acceptsLossReason(status) {
  return LOST_STATUSES.includes(status);
}
