import { db } from '../db/connection.js';
import { avatarUrlFor } from './userService.js';
import { projectTeamRoleFor } from './projectTeam.js';

/**
 * Servicio de acceso a datos para las tareas de un proyecto (lista de
 * pendientes + tablero Kanban).
 *
 * Una tarea puede colgar de un entregable (`deliverable_id`): así "Capítulo I y
 * II" deja de ser un título suelto en el plan y pasa a ser el paquete de
 * trabajo que hay que terminar para poder entregarlo. Es opcional — hay tareas
 * internas que no corresponden a ninguna entrega (ver la migración
 * `20261028000000_alter_tasks_add_deliverable_id.js`).
 *
 * Y puede tener un responsable (`assignee_user_id`), que es alguien del equipo
 * del proyecto: el líder o uno de sus colaboradores. Quiénes son el equipo lo
 * contesta `projectTeam.js`, el mismo módulo del que sale a quién se le puede
 * fijar un pago por el proyecto.
 */
export class TaskService {
  async createTask(projectId, title, { deliverableId = null } = {}) {
    const [id] = await db('tasks').insert({
      project_id: projectId,
      title,
      status: 'pendiente',
      deliverable_id: await this.#validDeliverableId(projectId, deliverableId)
    });
    return this.getTaskById(id);
  }

  /**
   * Las tareas del proyecto con el NOMBRE de su responsable.
   *
   * El nombre sale del join y no de una copia guardada en la fila (al revés
   * que `leads.assigned_to`): acá no hay un bot ni un campo de texto libre que
   * pueda nombrar a alguien sin cuenta, así que la única verdad es el id y una
   * copia solo daría la oportunidad de que la tarea diga «Kevin» mientras el
   * panel dice «Lucía».
   */
  async getTasksByProject(projectId) {
    const rows = await db('tasks')
      .leftJoin('users as responsable', 'responsable.id', 'tasks.assignee_user_id')
      .where('tasks.project_id', projectId)
      .orderBy('tasks.created_at', 'asc')
      .select(
        'tasks.*',
        'responsable.name as assignee_name',
        'responsable.avatar_filename as assignee_avatar_filename'
      );
    return rows.map(withAssignee);
  }

  async getTaskById(id) {
    const row = await db('tasks')
      .leftJoin('users as responsable', 'responsable.id', 'tasks.assignee_user_id')
      .where('tasks.id', id)
      .first(
        'tasks.*',
        'responsable.name as assignee_name',
        'responsable.avatar_filename as assignee_avatar_filename'
      );
    return row ? withAssignee(row) : row;
  }

  /**
   * Las tareas como las ve el CLIENTE en su portal: sin responsable.
   *
   * Quién del equipo hace cada cosa es reparto interno —el cliente contrató a
   * la empresa, no a una persona— y publicarlo le daría además los nombres y
   * las fotos del equipo entero. El filtro vive acá y no escondiendo campos en
   * el portal, por la misma razón que `forProjectView()` en Entregables: lo
   * que no viaja no se puede filtrar después por error.
   */
  async getTasksForClient(projectId) {
    const tasks = await this.getTasksByProject(projectId);
    return tasks.map(({
      assignee_user_id: _id,
      assignee_name: _name,
      assignee_avatar_url: _avatar,
      ...task
    }) => task);
  }

  async updateTaskStatus(id, status) {
    await db('tasks').where({ id }).update({ status });
    return this.getTaskById(id);
  }

  /**
   * Mueve la tarea a otro entregable, o la deja suelta (`null`). El entregable
   * tiene que ser del MISMO proyecto: si no, una tarea aparecería contando el
   * avance de un entregable de otro cliente.
   */
  async setTaskDeliverable(id, deliverableId) {
    const task = await this.getTaskById(id);
    if (!task) return null;
    await db('tasks').where({ id }).update({
      deliverable_id: await this.#validDeliverableId(task.project_id, deliverableId)
    });
    return this.getTaskById(id);
  }

  /**
   * Pone (o quita, con `null`) el responsable de una tarea.
   *
   * Tiene que ser alguien del equipo del proyecto —el líder o un colaborador—,
   * y eso se comprueba acá y no solo en el desplegable: lo que la pantalla no
   * ofrece entra igual por la API, la misma regla que `forProjectView()` en
   * Entregables y que `assignLead()` con el área comercial.
   *
   * **A quien ya no está en el equipo se le puede QUITAR pero no asignar de
   * nuevo** (409 `NOT_IN_TEAM`): si se le cambió el líder al proyecto o se
   * sacó a un colaborador, la tarea que tenía a su nombre sigue diciéndolo
   * —esconder quién la estaba haciendo es perder el dato que hace falta para
   * repartirla— y lo que se puede hacer es corregirla. Es el mismo reparto que
   * los pagos al equipo, donde el acuerdo de quien salió queda a la vista para
   * resolverlo.
   */
  async setTaskAssignee(id, userId) {
    const task = await this.getTaskById(id);
    if (!task) return null;

    if (userId === null || userId === undefined || userId === '') {
      await db('tasks').where({ id }).update({ assignee_user_id: null });
      return this.getTaskById(id);
    }

    const assigneeId = Number(userId);
    if (!Number.isInteger(assigneeId)) throw assigneeError('La persona indicada no es válida.', 'INVALID_ASSIGNEE');

    // Quitarle la tarea a quien ya salió del equipo pasa por la rama de
    // arriba; acá solo llega quien se quiere PONER como responsable.
    if (Number(task.assignee_user_id) !== assigneeId) {
      const user = await db('users').where({ id: assigneeId }).first('id', 'name');
      if (!user) throw assigneeError('Esa cuenta ya no existe en el panel.', 'INVALID_ASSIGNEE');

      const project = await db('projects').where({ id: task.project_id }).first('id', 'leader_id');
      const collaboratorIds = await db('project_collaborators')
        .where({ project_id: task.project_id })
        .pluck('user_id');

      if (!projectTeamRoleFor(assigneeId, { leaderId: project?.leader_id, collaboratorIds })) {
        throw assigneeError(
          `${user.name} no está en el equipo de este proyecto: agrégalo como líder o colaborador antes de darle una tarea.`,
          'NOT_IN_TEAM'
        );
      }
    }

    await db('tasks').where({ id }).update({ assignee_user_id: assigneeId });
    return this.getTaskById(id);
  }

  async deleteTask(id) {
    return db('tasks').where({ id }).del();
  }

  /**
   * Cuántas tareas tiene cada entregable y cuántas están completadas. Una
   * consulta para todo el proyecto en vez de una por entregable.
   */
  async countsByDeliverable(projectId) {
    const rows = await db('tasks')
      .where({ project_id: projectId })
      .whereNotNull('deliverable_id')
      .select('deliverable_id')
      .count('* as total')
      .sum({ done: db.raw("CASE WHEN status = 'completado' THEN 1 ELSE 0 END") })
      .groupBy('deliverable_id');

    const byDeliverable = new Map();
    for (const row of rows) {
      byDeliverable.set(Number(row.deliverable_id), {
        total: Number(row.total) || 0,
        done: Number(row.done) || 0
      });
    }
    return byDeliverable;
  }

  /**
   * `null` si no se indicó entregable; si se indicó, se comprueba que exista y
   * que sea de este proyecto. Mandar uno ajeno es un error de quien llama, no
   * algo que haya que guardar a medias.
   */
  async #validDeliverableId(projectId, deliverableId) {
    if (deliverableId === null || deliverableId === undefined || deliverableId === '') return null;

    const id = Number(deliverableId);
    if (!Number.isInteger(id)) throw invalidDeliverable('El entregable indicado no es válido.');

    const deliverable = await db('deliverables').where({ id }).first('id', 'project_id');
    if (!deliverable || Number(deliverable.project_id) !== Number(projectId)) {
      throw invalidDeliverable('Ese entregable no pertenece a este proyecto.');
    }
    return id;
  }
}

/**
 * Pedir un entregable de otro proyecto es un error de quien llama, no una falla
 * del servidor: el código deja que la ruta responda 400 en vez de 500.
 */
function invalidDeliverable(message) {
  const error = new Error(message);
  error.code = 'INVALID_DELIVERABLE';
  return error;
}

/**
 * Dos errores distintos porque se arreglan distinto: `INVALID_ASSIGNEE` es un
 * id que no existe (400, error de quien llama) y `NOT_IN_TEAM` es una persona
 * real que no trabaja este proyecto (409, algo que se resuelve agregándola al
 * equipo). El mismo reparto que `setAmount()` en los pagos al equipo.
 */
function assigneeError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/** La URL de la foto se arma en cada lectura, nunca se guarda (`avatarUrlFor`). */
function withAssignee({ assignee_avatar_filename: avatarFilename, ...row }) {
  return { ...row, assignee_avatar_url: avatarUrlFor(avatarFilename) };
}
