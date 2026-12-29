/**
 * Cómo se nombran los estados que NO mueve Proyectos: si el cliente pagó y si
 * ya se le liquidó al equipo. Los comparten la ficha del proyecto y Finanzas.
 */

/** Si el cliente pagó, sin importes. */
export const CLIENT_PAYMENT = {
  pagado: { label: 'Cliente: pagado', tone: 'pill-success', hint: 'Finanzas verificó el pago: se puede entregar.' },
  en_revision: { label: 'Cliente: pago en revisión', tone: 'pill-warning', hint: 'El cliente pagó y Finanzas todavía no lo verifica. No se entrega aún.' },
  no_pagado: { label: 'Cliente: no pagado', tone: 'pill-danger', hint: 'El cliente todavía no paga: no se le entrega.' },
  sin_cuota: { label: 'Cliente: sin cuota', tone: 'pill-neutral', hint: 'Falta indicar con qué cuota se cobra: sin eso no se puede entregar.' }
};

/** Si ya se le pagó a quien hizo y a quien revisó. Sin costos no hay estado. */
export const SETTLEMENT = {
  liquidado: { label: 'Equipo: liquidado', tone: 'pill-success', hint: 'Finanzas ya le pagó a todos los que cobran por este trabajo.' },
  parcial: { label: 'Equipo: liquidado en parte', tone: 'pill-warning', hint: 'Se le pagó a uno y falta el otro.' },
  no_liquidado: { label: 'Equipo: no liquidado', tone: 'pill-danger', hint: 'Finanzas todavía no paga este trabajo.' }
};

const SOLES = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
export function money(value) {
  return SOLES.format(Number(value) || 0);
}
