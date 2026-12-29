import fs from 'fs';
import path from 'path';
import { db } from '../db/connection.js';
import { workFileDir } from '../middleware/upload.js';
import { clientPaymentTag } from './deliveryGate.js';
import { projectTeamRoleFor } from './projectTeam.js';
import { normalizeTeamPayAmount } from './projectTeamPay.js';
import { isWorkStatus } from './workStatus.js';
import { WORK_SIDES, WORK_SIDE_LABELS, shapePay, sumCosts } from './workPay.js';

/**
 * El trabajo de un proyecto —sus entregables y sus actividades (`tasks`)— visto
 * por quién lo hace, quién lo revisa, cuánto cobra cada uno y qué archivos dejó.
 *
 * Un solo servicio para las dos tablas porque las reglas son las mismas; lo que
 * cambia es la tabla y el nombre de la columna de estado.
 */
export const WORK_KINDS = {
  deliverables: { table: 'deliverables', statusColumn: 'work_status', fileColumn: 'deliverable_id' },
  tasks: { table: 'tasks', statusColumn: 'status', fileColumn: 'task_id' }
};

function workError(message, code) {
  return Object.assign(new Error(message), { code });
}

/** Multer entrega el nombre leído como latin1: «Capítulo» llega «CapÃ­tulo». */
function utf8Name(name) {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return /[^\u0000-\u00ff]/.test(name) || decoded.includes('\ufffd') ? name : decoded;
}

/** Borra del disco los archivos que ya no referencia ninguna fila. */
export function unlinkWorkFiles(filenames) {
  for (const filename of filenames) fs.unlink(path.join(workFileDir, filename), () => {});
}

export class WorkItemService {
  async find(kind, id) {
    const def = WORK_KINDS[kind];
    if (!def || !Number.isInteger(Number(id))) return null;
    return (await db(def.table).where({ id }).first()) || null;
  }

  /**
   * Todo el trabajo del proyecto. `withPay` decide si viajan los importes: el
   * filtro va acá y no en la pantalla, como `forProjectView()`.
   */
  async listForProject(projectId, { withPay = false } = {}) {
    const lists = await Promise.all(
      Object.keys(WORK_KINDS).map((kind) => this.#list(kind, { project_id: projectId }, withPay))
    );
    return { deliverables: lists[0], tasks: lists[1] };
  }

  async getItem(kind, id, { withPay = false } = {}) {
    return (await this.#list(kind, { id }, withPay))[0] || null;
  }

  async #list(kind, filter, withPay) {
    const { table, statusColumn, fileColumn } = WORK_KINDS[kind];
    const [[column, value]] = Object.entries(filter);
    const rows = await db(table)
      .leftJoin('users as hace', 'hace.id', `${table}.assignee_user_id`)
      .leftJoin('users as revisa', 'revisa.id', `${table}.reviewer_user_id`)
      .where(`${table}.${column}`, value)
      .select(`${table}.*`, 'hace.name as assignee_name', 'revisa.name as reviewer_name');
    if (rows.length === 0) return [];

    const files = await db('work_files')
      .leftJoin('users', 'users.id', 'work_files.uploaded_by')
      .whereIn(`work_files.${fileColumn}`, rows.map((row) => row.id))
      .orderBy('work_files.id', 'asc')
      .select('work_files.id', `work_files.${fileColumn} as item_id`, 'work_files.original_name',
        'work_files.size', 'work_files.created_at', 'users.name as uploaded_by_name');

    return rows.map((row) => ({
      id: row.id,
      project_id: row.project_id,
      title: row.title,
      status: row[statusColumn],
      assignee_user_id: row.assignee_user_id,
      assignee_name: row.assignee_name,
      reviewer_user_id: row.reviewer_user_id,
      reviewer_name: row.reviewer_name,
      files: files.filter((file) => file.item_id === row.id).map(({ item_id: _id, ...file }) => file),
      ...(withPay ? shapePay(row) : {})
    }));
  }

  /**
   * Cambia el estado, las personas o los montos. Lo que no viene no se toca.
   *
   * A un puesto ya **liquidado** no se le cambia ni la persona ni el monto: la
   * fila diría que se le pagó a alguien, o una cifra, que no fue. Primero
   * Finanzas deshace la liquidación.
   */
  async update(kind, id, changes = {}) {
    const def = WORK_KINDS[kind];
    return db.transaction(async (trx) => {
      const row = await trx(def.table).where({ id }).forUpdate().first();
      if (!row) return null;
      const patch = {};

      if (changes.status !== undefined) {
        if (!isWorkStatus(changes.status)) throw workError('Ese estado no existe.', 'INVALID_WORK');
        patch[def.statusColumn] = changes.status;
      }

      for (const side of WORK_SIDES) {
        const userId = changes[`${side}UserId`];
        if (userId !== undefined) {
          const next = userId === null || userId === '' ? null : Number(userId);
          if (next !== null && !Number.isInteger(next)) throw workError('La persona indicada no es válida.', 'INVALID_WORK');
          if (next !== (row[`${side}_user_id`] ?? null)) {
            if (next !== null) await this.#assertInTeam(trx, row.project_id, next);
            patch[`${side}_user_id`] = next;
          }
        }

        const rawCost = changes[`${side}Cost`];
        if (rawCost !== undefined) {
          const cost = normalizeTeamPayAmount(rawCost);
          if (cost === undefined) {
            throw workError('El monto debe ser un número mayor que cero, o quedar vacío si no se paga.', 'INVALID_WORK');
          }
          const current = row[`${side}_cost`] === null ? null : Number(row[`${side}_cost`]);
          if (cost !== current) patch[`${side}_cost`] = cost;
        }

        const touched = `${side}_user_id` in patch || `${side}_cost` in patch;
        if (touched && row[`${side}_settled_at`]) {
          throw workError(
            `A quien ${WORK_SIDE_LABELS[side].toLowerCase()} este trabajo ya se le liquidó: para cambiar la persona o el monto, Finanzas tiene que deshacer la liquidación.`,
            'SETTLED'
          );
        }
      }

      if (Object.keys(patch).length > 0) await trx(def.table).where({ id }).update(patch);
      return true;
    });
  }

  async #assertInTeam(trx, projectId, userId) {
    const user = await trx('users').where({ id: userId }).first('id', 'name');
    if (!user) throw workError('Esa cuenta ya no existe en el panel.', 'INVALID_WORK');
    const project = await trx('projects').where({ id: projectId }).first('leader_id');
    const collaboratorIds = await trx('project_collaborators').where({ project_id: projectId }).pluck('user_id');
    if (!projectTeamRoleFor(userId, { leaderId: project?.leader_id, collaboratorIds })) {
      throw workError(
        `${user.name} no está en el equipo de este proyecto: agrégalo como líder o colaborador antes de darle trabajo.`,
        'NOT_IN_TEAM'
      );
    }
  }

  /** Marca (o deshace) que a esa persona ya se le pagó por este trabajo. */
  async setSettled(kind, id, side, settled, { actorId = null } = {}) {
    if (!WORK_SIDES.includes(side) || typeof settled !== 'boolean') {
      throw workError('Indica a quién se le liquida.', 'INVALID_WORK');
    }
    const { table } = WORK_KINDS[kind];
    return db.transaction(async (trx) => {
      const row = await trx(table).where({ id }).forUpdate().first();
      if (!row) return null;
      // Repetirlo no reescribe quién ni cuándo.
      if (settled === Boolean(row[`${side}_settled_at`])) return true;
      if (settled && row[`${side}_cost`] === null) {
        throw workError('Este trabajo no tiene un monto que liquidar.', 'NOTHING_TO_SETTLE');
      }
      if (settled && !row[`${side}_user_id`]) {
        throw workError('Falta indicar a quién se le paga este trabajo.', 'NOTHING_TO_SETTLE');
      }
      await trx(table).where({ id }).update({
        [`${side}_settled_at`]: settled ? trx.fn.now() : null,
        [`${side}_settled_by`]: settled ? actorId : null
      });
      return true;
    });
  }

  /**
   * Lo que Finanzas tiene que liquidar y lo que ya liquidó: una fila por
   * persona que cobra, no por entregable.
   */
  async listSettlements() {
    const lists = await Promise.all(Object.entries(WORK_KINDS).map(async ([kind, { table, statusColumn }]) => {
      const query = db(table)
        .join('projects', 'projects.id', `${table}.project_id`)
        .leftJoin('leads', 'leads.id', 'projects.lead_id')
        .where((q) => q.whereNotNull(`${table}.assignee_cost`).orWhereNotNull(`${table}.reviewer_cost`));
      // El pago del cliente es el del entregable: una actividad lo hereda.
      if (kind === 'tasks') query.leftJoin('deliverables', 'deliverables.id', 'tasks.deliverable_id');
      const rows = await query
        .leftJoin('finance_income', 'finance_income.id', 'deliverables.income_id')
        .leftJoin('users as hace', 'hace.id', `${table}.assignee_user_id`)
        .leftJoin('users as revisa', 'revisa.id', `${table}.reviewer_user_id`)
        .leftJoin('users as pago_hace', 'pago_hace.id', `${table}.assignee_settled_by`)
        .leftJoin('users as pago_revisa', 'pago_revisa.id', `${table}.reviewer_settled_by`)
        .select(
          `${table}.*`, 'projects.topic as project_topic', 'projects.lead_id as project_lead_id',
          'leads.full_name as client_name', 'deliverables.id as parent_id', 'deliverables.title as parent_title',
          'deliverables.status as delivery_status', 'deliverables.income_id as parent_income_id',
          'finance_income.estado as income_estado', 'hace.name as assignee_name', 'revisa.name as reviewer_name',
          'pago_hace.name as assignee_settled_by_name', 'pago_revisa.name as reviewer_settled_by_name'
        );

      return rows.flatMap((row) => WORK_SIDES
        .filter((side) => row[`${side}_cost`] !== null)
        .map((side) => ({
          key: `${kind}-${row.id}-${side}`,
          kind,
          item_id: row.id,
          side,
          side_label: WORK_SIDE_LABELS[side],
          title: row.title,
          deliverable_title: kind === 'tasks' ? row.parent_title : null,
          project_id: row.project_id,
          project_topic: row.project_topic,
          client_name: row.client_name,
          person: row[`${side}_name`],
          cost: Number(row[`${side}_cost`]),
          work_status: row[statusColumn],
          client_payment: row.parent_id
            ? clientPaymentTag({ fromSale: Boolean(row.project_lead_id), incomeId: row.parent_income_id, estado: row.income_estado })
            : null,
          delivered: row.parent_id ? row.delivery_status === 'entregado' : null,
          settled_at: row[`${side}_settled_at`] || null,
          settled_by_name: row[`${side}_settled_by_name`] || null
        })));
    }));

    const rows = lists.flat().sort((a, b) => a.project_id - b.project_id || a.key.localeCompare(b.key));
    const pending = rows.filter((row) => !row.settled_at);
    const done = rows.filter((row) => row.settled_at);
    return {
      rows,
      totals: {
        por_liquidar: { n: pending.length, total: sumCosts(pending.map((row) => row.cost)) },
        liquidado: { n: done.length, total: sumCosts(done.map((row) => row.cost)) }
      }
    };
  }

  // ---------------------------------------------------------------- ARCHIVOS

  async addFiles(kind, id, files, { uploadedBy = null } = {}) {
    await db('work_files').insert(files.map((file) => ({
      [WORK_KINDS[kind].fileColumn]: id,
      filename: file.filename,
      original_name: utf8Name(file.originalname).slice(0, 255),
      mime_type: (file.mimetype || '').slice(0, 150) || null,
      size: file.size,
      uploaded_by: uploadedBy
    })));
  }

  /** El archivo con el proyecto al que pertenece. */
  async getFile(fileId) {
    return db('work_files')
      .leftJoin('deliverables', 'deliverables.id', 'work_files.deliverable_id')
      .leftJoin('tasks', 'tasks.id', 'work_files.task_id')
      .where('work_files.id', fileId)
      .first('work_files.*', db.raw('COALESCE(deliverables.project_id, tasks.project_id) as project_id'));
  }

  async removeFile(file) {
    await db('work_files').where({ id: file.id }).del();
    unlinkWorkFiles([file.filename]);
  }

  /**
   * Los archivos que se van con un entregable o una actividad que se borra, o
   * un 409 si a alguien ya se le pagó por él: borrarlo se llevaría el único
   * registro de ese pago.
   */
  async prepareRemoval(kind, row) {
    if (row.assignee_settled_at || row.reviewer_settled_at) {
      throw workError(
        `«${row.title}» ya tiene un pago liquidado al equipo: no se puede quitar mientras Finanzas no lo deshaga.`,
        'SETTLED'
      );
    }
    return db('work_files').where({ [WORK_KINDS[kind].fileColumn]: row.id }).pluck('filename');
  }

  /** Todos los archivos de un proyecto, para limpiar el disco al borrarlo. */
  async filenamesOfProject(projectId) {
    return db('work_files')
      .leftJoin('deliverables', 'deliverables.id', 'work_files.deliverable_id')
      .leftJoin('tasks', 'tasks.id', 'work_files.task_id')
      .where('deliverables.project_id', projectId)
      .orWhere('tasks.project_id', projectId)
      .pluck('work_files.filename');
  }
}
