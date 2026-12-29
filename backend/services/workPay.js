/**
 * Lo que se le paga al equipo por un entregable o una actividad: al que lo hace
 * y al que lo revisa, cada uno con su monto y su liquidación. Puro y con test.
 */

/** Los dos puestos de un trabajo. */
export const WORK_SIDES = ['assignee', 'reviewer'];
export const WORK_SIDE_LABELS = { assignee: 'Hace', reviewer: 'Revisa' };

/** Las columnas con importes o pagos: solo viajan a quien puede verlos. */
const PAY_COLUMN = /^(assignee|reviewer)_(cost|settled_at|settled_by)$/;

/** La fila sin nada de dinero, para las rutas que solo piden `projects.view`. */
export function withoutPay(row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !PAY_COLUMN.test(key)));
}

/**
 * Si ya se le pagó al equipo por este trabajo:
 *   `null`          nadie fijó un costo: no hay nada que liquidar.
 *   `no_liquidado`  falta pagarle a todos los que cobran.
 *   `parcial`       se le pagó a uno y falta el otro.
 *   `liquidado`     no se le debe nada a nadie.
 */
export function settlementState(row) {
  const conCosto = WORK_SIDES.filter((side) => row[`${side}_cost`] !== null && row[`${side}_cost`] !== undefined);
  if (conCosto.length === 0) return null;
  const pagados = conCosto.filter((side) => row[`${side}_settled_at`]).length;
  if (pagados === 0) return 'no_liquidado';
  return pagados === conCosto.length ? 'liquidado' : 'parcial';
}

/** Los importes y las liquidaciones de una fila, listos para la pantalla. */
export function shapePay(row) {
  const cost = (value) => (value === null || value === undefined ? null : Number(value));
  return {
    assignee_cost: cost(row.assignee_cost),
    assignee_settled_at: row.assignee_settled_at || null,
    reviewer_cost: cost(row.reviewer_cost),
    reviewer_settled_at: row.reviewer_settled_at || null,
    settlement: settlementState(row)
  };
}

/** Suma en céntimos: con decimales, tres tercios no dan el total. */
export function sumCosts(values) {
  return values.reduce((total, value) => total + Math.round(Number(value || 0) * 100), 0) / 100;
}
