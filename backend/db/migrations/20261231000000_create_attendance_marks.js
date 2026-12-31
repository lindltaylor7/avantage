/**
 * Asistencia marcada desde la app móvil: quién, cuándo (hora del servidor) y
 * desde qué coordenadas.
 *
 * No guarda rostro ni huella: los comprueba el teléfono y nunca salen de él.
 * `user_name` es copia y `user_id` queda en NULL al borrar la cuenta, porque el
 * registro de asistencia tiene que sobrevivir a la baja de la persona.
 *
 * `attendance.view` abre las marcas de TODO el equipo. Marcar la propia no pide
 * permiso, igual que «Mi Horario». Se siembra a quien ya administra el panel.
 */
const PERMISO = { key: 'attendance.view', label: 'Asistencia del equipo (marcas y ubicación de cada persona)' };
const YA_ADMINISTRA = 'roles.manage';

export async function up(knex) {
  if (!(await knex.schema.hasTable('attendance_marks'))) {
    await knex.schema.createTable('attendance_marks', (table) => {
      table.increments('id').primary();
      table.integer('user_id').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.string('user_name', 255).notNullable();
      table.string('kind', 20).notNullable();
      table.datetime('marked_at').notNullable().index();
      table.decimal('latitude', 10, 7).notNullable();
      table.decimal('longitude', 10, 7).notNullable();
      table.integer('accuracy_m').unsigned().nullable();
      table.boolean('is_mocked').notNullable().defaultTo(false);
      table.string('device_id', 64).notNullable().index();
      table.string('device_label', 120).nullable();
      table.string('client_ref', 64).notNullable();
      table.unique(['user_id', 'client_ref'], { indexName: 'attendance_marks_ref_unique' });
    });
  }

  if (await knex('permissions').where({ key: PERMISO.key }).first()) return;
  const [permissionId] = await knex('permissions').insert(PERMISO);
  const previos = await knex('permissions').where({ key: YA_ADMINISTRA }).pluck('id');

  const roles = await knex('role_permissions').whereIn('permission_id', previos).distinct('role_id');
  for (const { role_id: roleId } of roles) {
    await knex('role_permissions').insert({ role_id: roleId, permission_id: permissionId });
  }
  const personas = await knex('user_permissions')
    .whereIn('permission_id', previos).where({ granted: true }).distinct('user_id');
  for (const { user_id: userId } of personas) {
    await knex('user_permissions').insert({ user_id: userId, permission_id: permissionId, granted: true });
  }
}

export async function down(knex) {
  const ids = await knex('permissions').where({ key: PERMISO.key }).pluck('id');
  await knex('role_permissions').whereIn('permission_id', ids).del();
  await knex('user_permissions').whereIn('permission_id', ids).del();
  await knex('permissions').whereIn('id', ids).del();
  await knex.schema.dropTableIfExists('attendance_marks');
}
