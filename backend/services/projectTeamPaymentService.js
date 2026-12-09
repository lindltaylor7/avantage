import { db } from '../db/connection.js';
import { avatarUrlFor } from './userService.js';
import {
  buildTeamPayRoster,
  normalizeTeamPayAmount,
  normalizeTeamPayNotes,
  teamPayRoleFor,
  teamPayTotals
} from './projectTeamPay.js';

/**
 * Acceso a datos de `project_team_payments`: cuánto se le va a pagar a cada
 * persona que trabaja un proyecto (al líder y a cada colaborador).
 *
 * Las reglas —el papel de cada quien, qué se acepta como monto, cómo se arma
 * la lista y cómo se suma— viven en `projectTeamPay.js`, que es puro y tiene
 * test. Acá solo está la base de datos.
 *
 * Es el **compromiso** y no la plata que salió: nada de esto entra en
 * `getOverview()`, igual que el `acuerdo` de la planilla. El desembolso se
 * registra en Finanzas → Salarios.
 */
export class ProjectTeamPaymentService {
  /** El líder y los colaboradores del proyecto, con nombre y foto. */
  async #teamOf(project) {
    const leaderRow = project.leader_id
      ? await db('users').where({ id: project.leader_id }).select('id', 'name', 'avatar_filename').first()
      : null;

    const collaboratorRows = await db('project_collaborators')
      .join('users', 'users.id', 'project_collaborators.user_id')
      .where('project_collaborators.project_id', project.id)
      .select('users.id', 'users.name', 'users.avatar_filename');

    const person = (row) => (row ? { id: row.id, name: row.name, avatar_url: avatarUrlFor(row.avatar_filename) } : null);
    return { leader: person(leaderRow), collaborators: collaboratorRows.map(person) };
  }

  /** Los montos ya acordados de un proyecto, con quién los fijó. */
  async #rowsOf(projectId) {
    const rows = await db('project_team_payments')
      .join('users', 'users.id', 'project_team_payments.user_id')
      .leftJoin('users as autor', 'autor.id', 'project_team_payments.updated_by')
      .where('project_team_payments.project_id', projectId)
      .select(
        'project_team_payments.*',
        'users.name as user_name',
        'users.avatar_filename',
        'autor.name as updated_by_name'
      );
    return rows.map(({ avatar_filename: avatarFilename, ...row }) => ({
      ...row,
      amount: Number(row.amount),
      avatar_url: avatarUrlFor(avatarFilename)
    }));
  }

  /**
   * La tarjeta completa: todo el equipo (tenga monto o no), los acuerdos de
   * quien ya salió del equipo, y los totales.
   *
   * Devuelve `null` si el proyecto no existe, para que la ruta conteste 404.
   */
  async rosterForProject(projectId) {
    const project = await db('projects').where({ id: projectId }).first();
    if (!project) return null;

    const { leader, collaborators } = await this.#teamOf(project);
    const rows = await this.#rowsOf(project.id);
    const members = buildTeamPayRoster({ leader, collaborators, rows });
    return { members, totals: teamPayTotals(members) };
  }

  /**
   * Fija (o corrige) lo que se le va a pagar a una persona por este proyecto.
   *
   * Un monto vacío **borra** el acuerdo en vez de guardar un cero: cero afirma
   * que a esa persona no se le paga nada, y eso es distinto de que todavía
   * nadie lo haya decidido (la misma razón por la que `leads.qualified` tiene
   * un tercer estado en vez de un `false` por defecto).
   *
   * Solo se le puede asignar a alguien que ESTÉ en el equipo: pagar por un
   * proyecto a quien no lo trabaja es, casi siempre, haberse equivocado de
   * proyecto o de persona. Lo que sí se deja es **corregir un acuerdo que ya
   * existe** aunque esa persona ya no esté en el equipo — el compromiso se
   * tomó y tiene que poder arreglarse o borrarse; un tope que impide tocar
   * justo lo que hay que resolver es el mismo error que tenía el control de
   * duplicados de leads antes de mirar solo los campos que cambian.
   */
  async setAmount(projectId, userId, { amount, notes, actorId = null } = {}) {
    const project = await db('projects').where({ id: projectId }).first();
    if (!project) return null;

    const user = await db('users').where({ id: userId }).first();
    if (!user) {
      const error = new Error('La persona seleccionada ya no existe en el sistema.');
      error.code = 'USER_NOT_FOUND';
      throw error;
    }

    const value = normalizeTeamPayAmount(amount);
    if (value === undefined) {
      const error = new Error('El monto debe ser un número mayor que cero.');
      error.code = 'INVALID_AMOUNT';
      throw error;
    }

    const existing = await db('project_team_payments')
      .where({ project_id: project.id, user_id: user.id })
      .first();

    if (value === null) {
      if (existing) await db('project_team_payments').where({ id: existing.id }).del();
      return this.rosterForProject(project.id);
    }

    if (!existing) {
      const collaboratorIds = await db('project_collaborators')
        .where({ project_id: project.id })
        .pluck('user_id');
      const role = teamPayRoleFor(user.id, { leaderId: project.leader_id, collaboratorIds });
      if (!role) {
        const error = new Error(
          `${user.name} no está en el equipo de este proyecto: agrégalo como líder o colaborador antes de asignarle un pago.`
        );
        error.code = 'NOT_IN_TEAM';
        throw error;
      }
    }

    const patch = {
      amount: value,
      notes: normalizeTeamPayNotes(notes),
      updated_by: actorId || null,
      updated_at: db.fn.now()
    };

    if (existing) {
      await db('project_team_payments').where({ id: existing.id }).update(patch);
    } else {
      await db('project_team_payments').insert({
        project_id: project.id,
        user_id: user.id,
        created_by: actorId || null,
        ...patch
      });
    }
    return this.rosterForProject(project.id);
  }

  /** Quita el acuerdo de una persona. Borrar lo que no existe no es un error. */
  async remove(projectId, userId) {
    const project = await db('projects').where({ id: projectId }).first();
    if (!project) return null;
    await db('project_team_payments').where({ project_id: project.id, user_id: userId }).del();
    return this.rosterForProject(project.id);
  }
}
