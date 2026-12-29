import fs from 'fs';
import path from 'path';
import { db } from '../db/connection.js';
import { uploadDir as projectUploadDir } from '../middleware/upload.js';
import { avatarUrlFor } from './userService.js';
import { projectProgress } from './projectProgress.js';
import { WorkItemService, unlinkWorkFiles } from './workItemService.js';
import {
  DEFAULT_PROJECT_TYPE,
  academicFieldsFor,
  normalizeProjectType
} from './projectType.js';

/**
 * Estado con el que nace un proyecto recién ganado, todavía sin el primer pago
 * verificado, y estado al que pasa cuando finanzas lo verifica.
 */
export const PROJECT_STATUS_LOCKED = 'Creado';
export const PROJECT_STATUS_ACTIVE = 'Activo';

/**
 * Añade a cada proyecto el pago inicial de su lead (`initial_payment`) y si eso
 * lo mantiene bloqueado (`is_locked`).
 *
 * El bloqueo se deriva del ingreso, no se guarda en el proyecto: así no hay dos
 * fuentes de verdad que puedan desincronizarse. Un proyecto sin pago inicial
 * registrado —los creados a mano y todos los anteriores a este flujo— no se
 * bloquea nunca.
 *
 * El importe viaja solo con `withAmount`, que lo pide únicamente el portal: ahí
 * es el cliente mirando su propia cuota. En Proyectos no se muestran importes, y
 * lo que viaja aunque no se dibuje se lee igual desde el navegador.
 */
async function attachPaymentGate(rows, { withAmount = false } = {}) {
  if (rows.length === 0) return rows;
  const leadIds = rows.map((r) => r.lead_id).filter(Boolean);
  if (leadIds.length === 0) {
    return rows.map((r) => ({ ...r, initial_payment: null, is_locked: false }));
  }

  const payments = await db('finance_income')
    .whereIn('lead_id', leadIds)
    .where('is_initial_payment', true)
    .select('id', 'lead_id', 'code', 'estado', ...(withAmount ? ['monto'] : []))
    .orderBy('id', 'asc');

  const byLead = new Map();
  for (const p of payments) {
    if (!byLead.has(p.lead_id)) byLead.set(p.lead_id, p);
  }

  return rows.map((row) => {
    const payment = row.lead_id ? byLead.get(row.lead_id) || null : null;
    return {
      ...row,
      initial_payment: payment,
      is_locked: Boolean(payment) && payment.estado !== 'verificado'
    };
  });
}

/** YYYY-MM-DD de una columna DATE, que mysql2 entrega a medianoche local. */
function dateOnly(value) {
  if (!value) return null;
  if (!(value instanceof Date)) return String(value).slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/**
 * Suma a cada proyecto el resumen de sus entregas (`deliveries`) y recalcula el
 * avance contándolas (ver `projectProgress()`). Dos consultas para toda la
 * lista, no dos por fila.
 */
async function attachDeliveries(rows) {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return rows;
  const [deliverables, tasks] = await Promise.all([
    db('deliverables').whereIn('project_id', ids).select('id', 'project_id', 'title', 'status', 'due_date'),
    db('tasks').whereIn('project_id', ids).select('project_id', 'status', 'deliverable_id')
  ]);
  const group = (list) => {
    const map = new Map();
    for (const item of list) {
      if (!map.has(item.project_id)) map.set(item.project_id, []);
      map.get(item.project_id).push(item);
    }
    return map;
  };
  const deliverablesBy = group(deliverables);
  const tasksBy = group(tasks);

  return rows.map((row) => {
    const own = deliverablesBy.get(row.id) || [];
    const next = own
      .filter((item) => item.status !== 'entregado' && item.due_date)
      .map((item) => ({ title: item.title, due_date: dateOnly(item.due_date) }))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))[0] || null;
    return {
      ...row,
      progress_percentage: projectProgress(tasksBy.get(row.id) || [], own),
      deliveries: { total: own.length, done: own.filter((item) => item.status === 'entregado').length, next }
    };
  });
}

/**
 * Servicio de acceso a datos para los proyectos generados automáticamente
 * cuando un lead alcanza el estado final del funnel de ventas ("ganado").
 */
export class ProjectService {
  /**
   * `projectNoticeService` avisa al equipo de que nació un proyecto. Se dispara
   * desde acá y no desde las rutas porque hay TRES caminos de alta (lead
   * ganado, cierre con pago inicial y alta manual): puesto en cada ruta, el
   * cuarto que se agregue se olvida.
   */
  /*
   * `importContractPlan(projectId)` copia las entregas del contrato. Llega como
   * función porque `deliverableService` se construye con este servicio.
   */
  constructor({ clientAccountService, emailService, projectNoticeService, importContractPlan = null } = {}) {
    this.importContractPlan = importContractPlan;
    this.clientAccountService = clientAccountService;
    this.emailService = emailService;
    this.projectNoticeService = projectNoticeService;
  }

  /**
   * Avisa de un proyecto recién creado sin hacer esperar a quien lo creó: el
   * aviso es un efecto secundario y un correo lento o caído no puede demorar
   * —ni mucho menos tumbar— el cierre de una venta.
   */
  #announceCreated(project, context) {
    this.projectNoticeService?.notifyProjectCreated(project, context).catch(() => {});
  }

  /**
   * Da de alta (si no existía) la cuenta del portal para el correo del
   * cliente y le manda la invitación por correo. Nunca debe tumbar la
   * creación del proyecto: cualquier falla acá solo se loguea, igual que el
   * resto de los efectos secundarios de notificación del sistema.
   */
  async #inviteClientToPortal(email, name) {
    if (!this.clientAccountService || !this.emailService || !email) return;
    try {
      const { account, isNew } = await this.clientAccountService.ensureAccountForEmail(email, name);
      if (!isNew) return;

      const activationUrl = `${(process.env.APP_BASE_URL || '').replace(/\/$/, '')}/portal/activar?token=${account.activation_token}`;
      const result = await this.emailService.sendClientPortalInviteEmail(account.email, { name, activationUrl });
      if (result?.success) {
        console.log(`📧 [Portal] Invitación enviada a ${account.email}${result.previewUrl ? ` (preview: ${result.previewUrl})` : ''}`);
      } else {
        console.warn(`⚠️ [Portal] No se pudo enviar la invitación a ${account.email}:`, result?.error);
      }
    } catch (error) {
      console.error(`❌ [Portal] Error al invitar al cliente ${email}:`, error.message);
    }
  }

  /**
   * El plan de entregas entra solo con el proyecto: dependía de un botón, y sin
   * apretarlo la ficha decía "sin entregables" con el contrato listándolos. Que
   * no haya contrato es normal, y ningún fallo de acá puede tumbar la venta.
   */
  async #importContractDeliverables(projectId) {
    if (!this.importContractPlan) return;
    try {
      await this.importContractPlan(projectId);
    } catch (error) {
      if (error.code !== 'NO_CONTRACT_PLAN') {
        console.warn(`⚠️ [Proyectos] No se copiaron las entregas del contrato al proyecto #${projectId}:`, error.message);
      }
    }
  }

  async createProjectFromLead(lead) {
    const existing = await db('projects').where({ lead_id: lead.id }).first();
    if (existing) return existing;

    const [id] = await db('projects').insert({
      lead_id: lead.id,
      topic: lead.topic,
      client_email: lead.email,
      client_phone: lead.phone,
      academic_level: lead.academic_level,
      field_of_study: lead.field_of_study,
      // Una venta cerrada en el funnel es un proyecto ACADÉMICO: el embudo
      // entero —el evaluador, el bot, la carrera y la universidad del lead— es
      // de asesoría de tesis, y el lead no tiene dónde declarar otra cosa. Se
      // escribe explícito aunque la columna tenga ese valor por defecto, para
      // que el día que el funnel sepa distinguirlos este sea el único sitio que
      // haya que cambiar y no una regla escondida en el esquema.
      project_type: DEFAULT_PROJECT_TYPE,
      status: 'Creado'
    });
    await this.#importContractDeliverables(id);
    await this.#inviteClientToPortal(lead.email, lead.full_name);

    const project = await this.getProjectById(id);
    this.#announceCreated(project, { origin: 'lead', clientName: lead.full_name || null });
    return project;
  }

  /**
   * Crea un proyecto manualmente, sin que provenga de un lead ganado en el funnel.
   *
   * Es el único camino por el que puede nacer un proyecto **empresarial**: el
   * del funnel es siempre académico. El nivel y la carrera los decide
   * `academicFieldsFor()` según el tipo y no lo que llegue en el cuerpo —un
   * proyecto de una empresa los guarda en NULL aunque la pantalla los mande—,
   * porque lo que no se filtra en el servidor entra igual por la API.
   */
  async createManualProject({
    topic, clientEmail, clientPhone, academicLevel, fieldOfStudy, deadline,
    projectType, createdByName = null
  }) {
    const type = normalizeProjectType(projectType) || DEFAULT_PROJECT_TYPE;
    const [id] = await db('projects').insert({
      lead_id: null,
      topic,
      client_email: clientEmail,
      client_phone: clientPhone,
      ...academicFieldsFor(type, { academicLevel, fieldOfStudy }),
      project_type: type,
      deadline: deadline || null,
      status: 'Creado'
    });
    await this.#inviteClientToPortal(clientEmail, null);

    const project = await this.getProjectById(id);
    this.#announceCreated(project, { origin: 'manual', createdByName });
    return project;
  }

  /** Proyectos del cliente autenticado en el portal, por su correo. */
  async getProjectsByClientEmail(email) {
    const rows = await db('projects')
      .select(
        'projects.*',
        db.raw('COUNT(tasks.id) as total_tasks'),
        db.raw("SUM(CASE WHEN tasks.status IN ('completado', 'revisado') THEN 1 ELSE 0 END) as completed_tasks")
      )
      .leftJoin('tasks', 'tasks.project_id', 'projects.id')
      .where('projects.client_email', email)
      .groupBy('projects.id')
      .orderBy('projects.created_at', 'desc');

    // El resumen de entregas es del equipo: al cliente le llega solo el avance.
    const withDeliveries = await attachDeliveries(rows.map(this.withProgress));
    return attachPaymentGate(withDeliveries.map(({ deliveries, ...row }) => row), { withAmount: true });
  }

  /**
   * El listado de Proyectos. Trae además **quién lo trabaja** (líder y
   * colaboradores) y el nombre del cliente, que vive en el lead: la tabla los
   * muestra como círculos y antes había que entrar a cada proyecto para saber
   * de quién era.
   *
   * Los colaboradores se piden en UNA consulta para todos los proyectos y se
   * reparten acá: una por fila convertía abrir la pantalla en N+1 consultas.
   */
  async getAllProjects() {
    const rows = await db('projects')
      .select(
        'projects.*',
        db.raw('MAX(leader.name) as leader_name'),
        // La foto del líder viaja como URL ya armada (`avatarUrlFor`), igual que
        // en cualquier otra lectura de usuarios: la tabla de Proyectos dibuja el
        // círculo con la imagen si la hay y con las iniciales si no.
        db.raw('MAX(leader.avatar_filename) as leader_avatar_filename'),
        db.raw('MAX(lead.full_name) as client_name'),
        db.raw('COUNT(tasks.id) as total_tasks'),
        db.raw("SUM(CASE WHEN tasks.status IN ('completado', 'revisado') THEN 1 ELSE 0 END) as completed_tasks")
      )
      .leftJoin('tasks', 'tasks.project_id', 'projects.id')
      .leftJoin('users as leader', 'leader.id', 'projects.leader_id')
      .leftJoin('leads as lead', 'lead.id', 'projects.lead_id')
      .groupBy('projects.id')
      .orderBy('projects.created_at', 'desc');

    const collaboratorsByProject = await this.#collaboratorsByProject(rows.map((row) => row.id));
    const withTeam = rows.map(({ leader_avatar_filename: leaderAvatar, ...row }) => ({
      ...this.withProgress(row),
      leader_avatar_url: avatarUrlFor(leaderAvatar),
      collaborators: collaboratorsByProject.get(row.id) || []
    }));

    return attachPaymentGate(await attachDeliveries(withTeam));
  }

  /** Los colaboradores de varios proyectos de una sola vez, agrupados por proyecto. */
  async #collaboratorsByProject(projectIds) {
    const byProject = new Map();
    if (projectIds.length === 0) return byProject;

    const rows = await db('project_collaborators')
      .join('users', 'users.id', 'project_collaborators.user_id')
      .whereIn('project_collaborators.project_id', projectIds)
      .select('project_collaborators.project_id', 'users.id', 'users.name', 'users.avatar_filename')
      .orderBy('users.name', 'asc');

    for (const row of rows) {
      if (!byProject.has(row.project_id)) byProject.set(row.project_id, []);
      byProject.get(row.project_id).push({
        id: row.id,
        name: row.name,
        avatar_url: avatarUrlFor(row.avatar_filename)
      });
    }
    return byProject;
  }

  /** `forClient`: lo pide el portal, que sí lleva el importe de su propia cuota. */
  async getProjectById(id, { forClient = false } = {}) {
    const [row] = await db('projects')
      .leftJoin('users as leader', 'leader.id', 'projects.leader_id')
      // La universidad vive en el lead, no en el proyecto: se trae de ahí para
      // poder sugerir la plantilla de tareas que le corresponde.
      .leftJoin('leads as lead', 'lead.id', 'projects.lead_id')
      .select(
        'projects.*',
        db.raw('MAX(leader.name) as leader_name'),
        db.raw('MAX(lead.university) as university'),
        db.raw('COUNT(tasks.id) as total_tasks'),
        db.raw("SUM(CASE WHEN tasks.status IN ('completado', 'revisado') THEN 1 ELSE 0 END) as completed_tasks")
      )
      .leftJoin('tasks', 'tasks.project_id', 'projects.id')
      .where('projects.id', id)
      .groupBy('projects.id');

    if (!row) return undefined;

    const collaborators = await this.getCollaborators(id);
    const [withGate] = await attachPaymentGate(
      await attachDeliveries([this.withProgress(row)]), { withAmount: forClient }
    );
    if (forClient) delete withGate.deliveries;
    return { ...withGate, collaborators };
  }

  /**
   * Puerta que usan las rutas que modifican un proyecto: mientras el primer
   * pago no esté verificado por finanzas, el proyecto se puede mirar pero no
   * gestionar. Devuelve el proyecto si se puede tocar; lanza si no.
   */
  async assertManageable(id) {
    const project = await this.getProjectById(id);
    if (!project) return null;
    if (project.is_locked) {
      // Sin el monto a propósito: en el módulo de proyectos no se muestran
      // importes — el dinero se consulta en Finanzas, con su propio permiso.
      const error = new Error(
        `Este proyecto está a la espera de que Finanzas verifique el primer pago ` +
        `(${project.initial_payment?.code || 'ingreso'}). Hasta entonces solo se puede consultar.`
      );
      error.code = 'PROJECT_LOCKED';
      throw error;
    }
    return project;
  }

  /**
   * Sincroniza el estado del proyecto de un lead con la verificación de su
   * pago inicial. Solo mueve la pareja "Creado" ⇄ "Activo": si el equipo ya
   * avanzó el proyecto a otro estado, no se le toca.
   */
  async syncStatusWithPayment(leadId, { verified } = {}) {
    if (!leadId) return null;
    const project = await db('projects').where({ lead_id: leadId }).first();
    if (!project) return null;

    const from = verified ? PROJECT_STATUS_LOCKED : PROJECT_STATUS_ACTIVE;
    const to = verified ? PROJECT_STATUS_ACTIVE : PROJECT_STATUS_LOCKED;
    if (project.status !== from) return this.getProjectById(project.id);

    await db('projects').where({ id: project.id }).update({ status: to });
    return this.getProjectById(project.id);
  }

  /**
   * Edita los datos del proyecto (tema, cliente, nivel, carrera, plazo).
   *
   * No pasa por la puerta del pago verificado: el bloqueo existe para que no
   * se trabaje un proyecto todavía sin cobrar, no para impedir corregir el
   * correo o el celular con el que se creó. Solo se tocan los campos que
   * llegan, para que la pantalla pueda mandar un formulario parcial.
   */
  async updateProject(id, { topic, clientEmail, clientPhone, academicLevel, fieldOfStudy, deadline, projectType }) {
    const project = await db('projects').where({ id }).first();
    if (!project) return null;

    const changes = {};
    if (topic !== undefined) {
      const clean = String(topic).trim();
      if (!clean) throw new Error('El tema/nombre del proyecto es requerido.');
      changes.topic = clean;
    }
    if (clientEmail !== undefined) {
      const clean = String(clientEmail).trim();
      if (!clean.includes('@')) throw new Error('Proporcione un correo de cliente válido.');
      changes.client_email = clean;
    }
    if (clientPhone !== undefined) changes.client_phone = String(clientPhone).trim() || null;

    /*
     * El tipo manda sobre el nivel y la carrera, así que las tres columnas se
     * resuelven juntas y no una por una: pasar un proyecto a empresarial le
     * borra los dos campos académicos (ver `academicFieldsFor()`), y dejarlos
     * colgados haría que la tabla le siguiera atribuyendo una carrera a una
     * empresa. Un cuerpo que no manda el tipo no lo cambia —la pantalla puede
     * mandar un formulario parcial— pero igual se consulta el guardado, porque
     * de él depende qué hacer con los campos académicos que sí llegaron.
     */
    const type = normalizeProjectType(projectType);
    if (type === undefined && projectType !== undefined) {
      throw new Error('El tipo de proyecto no es válido: debe ser académico o empresarial.');
    }
    const effectiveType = type || normalizeProjectType(project.project_type) || DEFAULT_PROJECT_TYPE;
    if (type) changes.project_type = type;

    if (academicLevel !== undefined || fieldOfStudy !== undefined || type) {
      const fields = academicFieldsFor(effectiveType, {
        academicLevel: academicLevel !== undefined ? academicLevel : project.academic_level,
        fieldOfStudy: fieldOfStudy !== undefined ? fieldOfStudy : project.field_of_study
      });
      Object.assign(changes, fields);
    }
    if (deadline !== undefined) changes.deadline = deadline || null;

    if (Object.keys(changes).length > 0) await db('projects').where({ id }).update(changes);

    // El correo del cliente es su identidad en el portal: si cambia, hay que
    // darle de alta la cuenta nueva o nunca vería este proyecto.
    if (changes.client_email && changes.client_email !== project.client_email) {
      await this.#inviteClientToPortal(changes.client_email, null);
    }
    return this.getProjectById(id);
  }

  /**
   * Borra el proyecto y todo lo que cuelga de él (tareas, colaboradores y
   * línea de tiempo caen por CASCADE en la base). Los adjuntos de los hitos se
   * borran del disco acá, porque de esos la base no sabe nada.
   *
   * Lo que NO se toca es el dinero: los ingresos del lead siguen en Finanzas,
   * que es donde tienen que cuadrar con el banco aunque el proyecto se haya
   * creado por error.
   */
  async deleteProject(id) {
    const project = await db('projects').where({ id }).first();
    if (!project) return null;

    const attachments = await db('project_updates')
      .where({ project_id: id })
      .whereNotNull('attachment_filename')
      .select('attachment_filename');
    const workFiles = await new WorkItemService().filenamesOfProject(id);

    await db('projects').where({ id }).del();
    unlinkWorkFiles(workFiles);

    for (const { attachment_filename: filename } of attachments) {
      fs.unlink(path.join(projectUploadDir, filename), () => {});
    }
    return project;
  }

  async updateProjectStatus(id, status) {
    await db('projects').where({ id }).update({ status });
    return this.getProjectById(id);
  }

  async updateDeadline(id, deadline) {
    await db('projects').where({ id }).update({ deadline: deadline || null });
    return this.getProjectById(id);
  }

  async updateLeader(id, leaderId) {
    let validLeaderId = null;
    if (leaderId) {
      const userExists = await db('users').where({ id: leaderId }).first();
      if (userExists) validLeaderId = leaderId;
    }
    await db('projects').where({ id }).update({ leader_id: validLeaderId });
    return this.getProjectById(id);
  }

  async getCollaborators(projectId) {
    const rows = await db('project_collaborators')
      .join('users', 'users.id', 'project_collaborators.user_id')
      .where('project_collaborators.project_id', projectId)
      .select('users.id', 'users.name', 'users.email', 'users.avatar_filename')
      .orderBy('users.name', 'asc');
    return rows.map(({ avatar_filename: avatarFilename, ...row }) => ({
      ...row,
      avatar_url: avatarUrlFor(avatarFilename)
    }));
  }

  async addCollaborator(projectId, userId) {
    if (userId) {
      const userExists = await db('users').where({ id: userId }).first();
      if (!userExists) {
        throw new Error('El usuario seleccionado ya no existe en el sistema.');
      }
    }
    const existing = await db('project_collaborators').where({ project_id: projectId, user_id: userId }).first();
    if (!existing) {
      await db('project_collaborators').insert({ project_id: projectId, user_id: userId });
    }
    return this.getProjectById(projectId);
  }

  async removeCollaborator(projectId, userId) {
    await db('project_collaborators').where({ project_id: projectId, user_id: userId }).del();
    return this.getProjectById(projectId);
  }

  withProgress(row) {
    const totalTasks = Number(row.total_tasks) || 0;
    const completedTasks = Number(row.completed_tasks) || 0;
    return {
      ...row,
      total_tasks: totalTasks,
      completed_tasks: completedTasks,
      progress_percentage: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0
    };
  }
}
