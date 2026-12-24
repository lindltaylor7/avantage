/**
 * Cerrar las sesiones de UNA persona: `user_id` dice a quién alcanza el corte y
 * NULL sigue significando «a todos», que es lo que son las filas anteriores.
 *
 * Va **sin llave foránea** a propósito. Con SET NULL, borrar esa cuenta
 * convertiría su corte en uno general; con CASCADE se borraría la fila, y el id
 * de la última es la versión de sesión: un MySQL que lo reutilice después de un
 * reinicio daría un corte que no corta nada.
 */
export async function up(knex) {
  if (await knex.schema.hasColumn('session_revocations', 'user_id')) return;
  await knex.schema.alterTable('session_revocations', (table) => {
    table.integer('user_id').unsigned().nullable();
  });
}

export async function down(knex) {
  if (!(await knex.schema.hasColumn('session_revocations', 'user_id'))) return;
  // Sin la columna, un corte individual pasaría a leerse como general.
  await knex('session_revocations').whereNotNull('user_id').del();
  await knex.schema.alterTable('session_revocations', (table) => {
    table.dropColumn('user_id');
  });
}
