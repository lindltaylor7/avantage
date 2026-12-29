/**
 * El estado del TRABAJO de un entregable o de una actividad, que es lo que
 * mueve el equipo del proyecto: por hacer → haciendo → hecho → revisado.
 *
 * Los otros tres no están en esta lista porque no los mueve Proyectos y son
 * independientes entre sí: si el cliente pagó y si se le liquidó al equipo son
 * de Finanzas, y si se entregó al cliente es de la entrega. Un trabajo puede
 * estar entregado y sin liquidar; en una sola fila de siete columnas no se
 * podría decir.
 *
 * Las claves son las que `tasks.status` ya tenía guardadas; lo nuevo es
 * `revisado`. Espejo de `backend/services/workStatus.js`, con test que los compara.
 */
export const WORK_STATUSES = [
  { key: 'pendiente', label: 'Por hacer', icon: '📋' },
  { key: 'en_progreso', label: 'Haciendo', icon: '⚙️' },
  { key: 'completado', label: 'Hecho', icon: '✅' },
  { key: 'revisado', label: 'Revisado', icon: '🔍' }
];

export function isWorkStatus(status) {
  return WORK_STATUSES.some((item) => item.key === status);
}

/** ¿El trabajo está hecho? Revisado también: es el paso siguiente, no otro. */
export function isWorkDone(status) {
  return status === 'completado' || status === 'revisado';
}

export function workStatusLabel(status) {
  return (WORK_STATUSES.find((item) => item.key === status) || WORK_STATUSES[0]).label;
}
