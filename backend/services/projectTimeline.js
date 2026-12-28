import { db } from '../db/connection.js';
import { clientPaymentTag } from './deliveryGate.js';

/**
 * La línea de tiempo de un proyecto: cobros, entregas y avances en un solo eje.
 *
 * No tiene tabla propia: son fechas que ya están guardadas en otras, leídas
 * juntas. Una tabla de eventos obligaría a escribir cada entrega dos veces y a
 * decidir cuál de las dos dice la verdad. No lleva importes: de una cuota viaja
 * si se pagó, nada más.
 */

const LIMA_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });

/** Una columna DATE llega como Date a medianoche LOCAL; no se puede pasar por UTC. */
function dateColumn(value) {
  if (!value) return null;
  if (!(value instanceof Date)) return String(value).slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** Un TIMESTAMP es un instante: su día es el de Lima, no el del servidor. */
function limaDay(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : LIMA_DAY.format(date);
}

const PAYMENT_TEXT = {
  pagado: 'Pagó',
  en_revision: 'En revisión',
  no_pagado: 'No pagó'
};

/**
 * Arma los eventos. Pura: recibe las filas y el día de hoy.
 *
 * `tone`: `done` ocurrió · `planned` está por venir · `late` se pasó de fecha ·
 * `review` espera a Finanzas. Lo que no tiene fecha no se descarta: vuelve en
 * `undated`, o desaparecería sin que nadie lo note.
 */
export function buildProjectTimeline({
  project, signedContracts = [], payments = [], deliverables = [], updates = [], today
}) {
  const events = [];
  const undated = [];
  const add = (event) => (event.date ? events : undated).push(event);

  add({ id: 'created', lane: 'proyecto', date: limaDay(project.created_at), label: 'Proyecto creado', detail: null, tone: 'done' });

  const deadline = dateColumn(project.deadline);
  if (deadline) {
    const closed = ['Entregado', 'Cancelado'].includes(project.status);
    add({
      id: 'deadline', lane: 'proyecto', date: deadline, label: 'Fecha límite', detail: null,
      tone: closed ? 'done' : (deadline < today ? 'late' : 'planned')
    });
  }
  for (const doc of signedContracts) {
    add({
      id: `contract-${doc.id}`, lane: 'proyecto', date: dateColumn(doc.signed_at),
      label: doc.title || 'Contrato firmado', detail: 'Firmado', tone: 'done'
    });
  }

  // El número sale del orden de vencimiento y no de `cuota`, que es un texto
  // que se queda viejo cuando el cronograma se mueve.
  payments.forEach((payment, index) => {
    const tag = clientPaymentTag({ incomeId: payment.id, estado: payment.estado });
    const date = dateColumn(payment.due_date) || dateColumn(payment.fecha);
    add({
      id: `payment-${payment.id}`, lane: 'cobros', date,
      label: `Cuota ${index + 1} de ${payments.length}`,
      detail: tag === 'no_pagado' && !(date && date < today) ? 'Por vencer' : PAYMENT_TEXT[tag],
      tone: tag === 'pagado' ? 'done'
        : tag === 'en_revision' ? 'review'
          : (date && date < today ? 'late' : 'planned')
    });
  });

  for (const item of deliverables) {
    const due = dateColumn(item.due_date);
    const deliveredAt = dateColumn(item.delivered_at);
    if (item.status === 'entregado') {
      add({
        id: `deliverable-${item.id}`, lane: 'entregables', date: deliveredAt || due, label: item.title,
        detail: due && deliveredAt && deliveredAt > due ? 'Entregado fuera de fecha' : 'Entregado', tone: 'done'
      });
    } else {
      const late = Boolean(due) && due < today;
      add({
        id: `deliverable-${item.id}`, lane: 'entregables', date: due, label: item.title,
        detail: late ? 'Atrasado' : 'Por entregar', tone: late ? 'late' : 'planned'
      });
    }
  }

  for (const update of updates) {
    const text = String(update.content || '').replace(/\s+/g, ' ').trim();
    add({
      id: `update-${update.id}`, lane: 'avances', date: limaDay(update.created_at),
      label: text.length > 70 ? `${text.slice(0, 69)}…` : text,
      detail: update.author_name || null, tone: 'done'
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date));
  return { today, events, undated };
}

export class ProjectTimelineService {
  /** `null` si el proyecto no existe. */
  async getForProject(projectId) {
    const project = await db('projects').where({ id: projectId })
      .first('id', 'lead_id', 'created_at', 'deadline', 'status');
    if (!project) return null;

    const [signedContracts, payments, deliverables, updates] = await Promise.all([
      project.lead_id
        ? db('signed_contracts').where({ lead_id: project.lead_id }).select('id', 'title', 'signed_at')
        : [],
      // Sin `monto` en el select: lo que no se lee no puede viajar por error.
      project.lead_id
        ? db('finance_income').where({ lead_id: project.lead_id })
          .select('id', 'estado', 'due_date', 'fecha').orderBy('due_date', 'asc').orderBy('id', 'asc')
        : [],
      db('deliverables').where({ project_id: projectId })
        .select('id', 'title', 'status', 'due_date', 'delivered_at').orderBy('position', 'asc'),
      db('project_updates').leftJoin('users', 'users.id', 'project_updates.author_id')
        .where('project_updates.project_id', projectId)
        .select('project_updates.id', 'project_updates.content', 'project_updates.created_at', 'users.name as author_name')
    ]);

    return buildProjectTimeline({
      project, signedContracts, payments, deliverables, updates, today: LIMA_DAY.format(new Date())
    });
  }
}
