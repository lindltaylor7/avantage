/**
 * Cerrar todas las sesiones del panel: la tabla del corte y su permiso.
 *
 * El id de la última fila es la versión de sesión vigente (ver
 * `backend/services/sessionService.js`), y cada fila dice quién cortó y cuándo.
 * `revoked_by` es SET NULL: borrar esa cuenta no puede borrar el corte, que
 * reviviría las sesiones cerradas.
 *
 * El permiso se siembra SOLO al rol Administrador, no a quien tenga
 * `roles.manage`: echa a todo el equipo a la vez.
 */
const PERMISO = {
  key: 'sessions.manage',
  label: 'Cerrar las sesiones activas de todos los usuarios'
};

export async function up(knex) {
  if (!(await knex.schema.hasTable('session_revocations'))) {
    await knex.schema.createTable('session_revocations', (table) => {
      table.increments('id').primary();
      table.integer('revoked_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    });
  }

  if (!(await knex('permissions').where({ key: PERMISO.key }).first())) {
    await knex('permissions').insert(PERMISO);
  }
  const permiso = await knex('permissions').where({ key: PERMISO.key }).first();
  const admin = await knex('roles').where({ name: 'Administrador' }).first();
  if (!admin) return;

  const fila = { role_id: admin.id, permission_id: permiso.id };
  if (!(await knex('role_permissions').where(fila).first())) {
    await knex('role_permissions').insert(fila);
  }
}

export async function down(knex) {
  const ids = await knex('permissions').where({ key: PERMISO.key }).pluck('id');
  if (ids.length) {
    await knex('role_permissions').whereIn('permission_id', ids).del();
    if (await knex.schema.hasTable('user_permissions')) {
      await knex('user_permissions').whereIn('permission_id', ids).del();
    }
    await knex('permissions').whereIn('id', ids).del();
  }
  await knex.schema.dropTableIfExists('session_revocations');
}
