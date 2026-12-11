/**
 * Agrega `tasks.assignee_user_id`: quién hace esta tarea.
 *
 * El proyecto sabía QUÉ hay que hacer (las tareas), PARA QUÉ entrega
 * (`deliverable_id`) y QUIÉNES lo trabajan (el líder y los colaboradores),
 * pero no las unía: con un equipo de tres y treinta tareas, quién se encarga
 * de cada una se coordinaba por WhatsApp y no quedaba escrito en ningún lado.
 * El tablero y la tabla mostraban el trabajo de todos como si fuera de nadie.
 *
 * **Las opciones son el equipo del proyecto y no el panel entero**: una tarea
 * la hace quien lleva ese proyecto, y ofrecer las cuarenta cuentas del CRM es
 * cómo se termina con una tarea a nombre de alguien de ventas que no la va a
 * mirar nunca (el mismo problema que `worksLeads()` vino a resolver en el
 * desplegable de asignación de leads, y `projectAssignees()` en el de Líder).
 * La regla vive en `projectTeam.js` —líder + colaboradores, el líder gana si
 * figura en los dos lados— y es la MISMA que decide a quién se le puede fijar
 * un pago por el proyecto: quiénes trabajan esto es una sola pregunta.
 *
 * Nullable y sin valor por defecto: «todavía no se repartió» es información y
 * es el estado en el que nacen todas las tareas que ya existen. Un responsable
 * por defecto —el líder, por ejemplo— diría que alguien se hizo cargo de
 * treinta tareas que nadie miró, el mismo daño con el signo cambiado que hacía
 * `leads.qualified` cuando se derivaba de la etapa.
 *
 * ON DELETE SET NULL y no CASCADE: dar de baja a una persona no puede borrar
 * el trabajo del proyecto. La tarea queda sin responsable, visible, y se
 * reasigna — igual que `deliverable_id` cuando se quita un entregable del plan.
 *
 * Cada paso pregunta antes de hacer porque en MySQL el DDL **no es
 * transaccional**: una migración que muere a la mitad deja su DDL aplicado y a
 * sí misma sin registrar, y el reintento choca contra "Duplicate column name"
 * sin forma de avanzar ni de volver atrás.
 */

/*
 * El ayudante de índices se repite en cada migración en vez de vivir en un
 * módulo compartido, y es a propósito: una migración es una foto de un momento
 * del esquema, así que lo que importa de afuera tiene que poder cambiar sin
 * cambiarla.
 */
async function hasIndex(knex, tabla, indice) {
  const [rows] = await knex.raw(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [tabla, indice]
  );
  return rows.length > 0;
}

export async function up(knex) {
  if (!(await knex.schema.hasColumn('tasks', 'assignee_user_id'))) {
    await knex.schema.alterTable('tasks', (table) => {
      table.integer('assignee_user_id').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
    });
  }

  // El acceso es siempre "las tareas de esta persona" o "quién tiene esta
  // tarea": la columna se lee junto al proyecto, nunca sola.
  if (!(await hasIndex(knex, 'tasks', 'tasks_assignee_user_id_index'))) {
    await knex.schema.alterTable('tasks', (table) => table.index('assignee_user_id'));
  }
}

export async function down(knex) {
  // Simétrico con un `up()` que pudo morir a la mitad: un `down()` que asume
  // el estado completo no se puede correr después, que es lo único para lo que
  // existe.
  if (await hasIndex(knex, 'tasks', 'tasks_assignee_user_id_index')) {
    await knex.schema.alterTable('tasks', (table) => table.dropIndex('assignee_user_id'));
  }

  if (await knex.schema.hasColumn('tasks', 'assignee_user_id')) {
    await knex.schema.alterTable('tasks', (table) => {
      // La clave foránea se suelta antes de la columna: MySQL no deja dropear
      // una columna que todavía sostiene una restricción.
      table.dropForeign('assignee_user_id');
      table.dropColumn('assignee_user_id');
    });
  }
}
