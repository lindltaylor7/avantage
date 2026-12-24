/**
 * El horario en que cada persona puede usar el panel.
 *
 * Sin fila no hay límite: al desplegar no se bloquea a nadie. No es
 * `work_schedule`, aunque también sea una semana: aquella la edita su dueño y no
 * decide nada, así que con ella cualquiera se levantaría su propio bloqueo.
 *
 * `days` guarda siete posiciones, lunes primero: `{ from, to }` o `null` si ese
 * día no entra. Se lee y se escribe siempre entera.
 *
 * Usa el permiso `sessions.manage` —quién puede estar adentro y cuándo es la
 * misma decisión que sacarlo—, así que su etiqueta pasa a nombrar las dos cosas.
 */
const CLAVE = 'sessions.manage';

export async function up(knex) {
  if (!(await knex.schema.hasTable('user_access_schedules'))) {
    await knex.schema.createTable('user_access_schedules', (table) => {
      table.integer('user_id').unsigned().notNullable().primary()
        .references('id').inTable('users').onDelete('CASCADE');
      table.text('days').notNullable();
      table.integer('updated_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
  }
  await knex('permissions').where({ key: CLAVE })
    .update({ label: 'Control de acceso: cerrar sesiones y horario de ingreso de cada usuario' });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('user_access_schedules');
  await knex('permissions').where({ key: CLAVE })
    .update({ label: 'Cerrar las sesiones activas de todos los usuarios' });
}
