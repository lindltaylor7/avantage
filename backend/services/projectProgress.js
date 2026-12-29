import { isWorkDone } from './workStatus.js';

/**
 * El avance de un proyecto, contando sus tareas Y sus entregas.
 *
 * Contaba solo tareas, así que un proyecto con todo entregado y sin tareas
 * cargadas marcaba 0 %. Dos reglas: un entregable SIN tareas es una unidad de
 * trabajo por sí mismo (hecha cuando se entrega), y las tareas de un entregable
 * YA entregado cuentan como hechas aunque nadie las haya marcado — el trabajo
 * salió. Sin entregables el resultado es exactamente el de antes.
 *
 * Espejo en `src/projectProgress.js` (la ficha lo recalcula al mover tareas);
 * `projectDelivery.test.js` compara los dos.
 */
export function projectProgress(tasks = [], deliverables = []) {
  const delivered = new Set(deliverables.filter((d) => d.status === 'entregado').map((d) => Number(d.id)));
  const withTasks = new Set(tasks.map((t) => Number(t.deliverable_id)).filter(Boolean));

  let total = tasks.length;
  let done = tasks.filter((t) => isWorkDone(t.status) || delivered.has(Number(t.deliverable_id))).length;
  for (const item of deliverables) {
    if (withTasks.has(Number(item.id))) continue;
    total += 1;
    if (delivered.has(Number(item.id))) done += 1;
  }
  return total > 0 ? Math.round((done / total) * 100) : 0;
}
