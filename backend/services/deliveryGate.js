/**
 * La regla de cobro de una entrega, en un solo sitio.
 *
 * El primer producto de un entregable se envía cuando Finanzas VERIFICÓ su
 * cuota (decisión del 28/12/2026). Antes bastaba con `pagado` —el cliente dice
 * que pagó— y un entregable sin cuota no tenía freno, que era el caso de todos
 * los importados del contrato.
 */

/** ¿El estado de la cuota atada impide entregar? Todo lo que no esté verificado. */
export function blocksDelivery(incomeEstado) {
  return incomeEstado !== 'verificado';
}

/**
 * Por qué no se puede entregar todavía, o `null` si se puede.
 *
 * `fromSale` es que el proyecto venga de un cliente (`projects.lead_id`): ahí
 * toda entrega se cobra y sin cuota atada no hay forma de saber si ya se pagó.
 * Un proyecto libre no tiene a quién cobrarle, así que sin cuota no se frena.
 */
export function deliveryBlockReason({ fromSale, incomeId, estado, code, cuota }) {
  if (!incomeId) {
    return fromSale
      ? 'Falta indicar con qué cuota se cobra este entregable. Se ata en el módulo de Entregables.'
      : null;
  }
  if (!blocksDelivery(estado)) return null;
  return estado === 'pagado'
    ? `El cliente pagó la cuota ${cuota} (${code}), pero Finanzas todavía no la verifica.`
    : `La cuota ${cuota} (${code}) todavía no está pagada.`;
}

/**
 * Si el cliente pagó, dicho para el módulo de Proyectos: una palabra y nunca un
 * importe ni el código de la cuota. `null` = no hay nada que cobrar.
 */
export function clientPaymentTag({ fromSale, incomeId, estado }) {
  if (!incomeId) return fromSale ? 'sin_cuota' : null;
  if (estado === 'verificado') return 'pagado';
  return estado === 'pagado' ? 'en_revision' : 'no_pagado';
}
