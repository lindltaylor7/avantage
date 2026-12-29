/**
 * Quién hace, quién revisa, cuánto se le paga a cada uno y si ya se le pagó,
 * para cada **entregable** y cada **actividad** (`tasks`) de un proyecto. Y
 * `work_files`, los archivos que son el producto de ese trabajo.
 *
 * Son las mismas columnas en las dos tablas porque las dos se trabajan igual.
 * Todo es nullable: hay entregables que nadie revisa, los hay que revisa el
 * mismo que los hizo, y hay trabajo sin costo. Un costo en NULL es «nadie lo
 * fijó», no cero.
 *
 * Lo liquidado va por persona y no por entregable: al que hizo se le puede
 * haber pagado y al que revisó todavía no.
 *
 * Lo que NO se guarda acá es si el cliente pagó (sale de la cuota) ni el
 * vocabulario de `status` en `deliverables`, que sigue siendo si se entregó.
 */
const PERSONAS = ['assignee_user_id', 'reviewer_user_id', 'assignee_settled_by', 'reviewer_settled_by'];
const MONTOS = ['assignee_cost', 'reviewer_cost'];
const FECHAS = ['assignee_settled_at', 'reviewer_settled_at'];
const TABLAS = ['deliverables', 'tasks'];
// `tasks.assignee_user_id` es de una migración anterior: este `down` no la toca.
const esPropia = (tabla, columna) => !(tabla === 'tasks' && columna === 'assignee_user_id');

export async function up(knex) {
  for (const tabla of TABLAS) {
    for (const columna of PERSONAS) {
      if (await knex.schema.hasColumn(tabla, columna)) continue;
      await knex.schema.alterTable(tabla, (table) => {
        table.integer(columna).unsigned().nullable()
          .references('id').inTable('users').onDelete('SET NULL');
      });
    }
    for (const columna of MONTOS) {
      if (await knex.schema.hasColumn(tabla, columna)) continue;
      await knex.schema.alterTable(tabla, (table) => { table.decimal(columna, 12, 2).nullable(); });
    }
    for (const columna of FECHAS) {
      if (await knex.schema.hasColumn(tabla, columna)) continue;
      await knex.schema.alterTable(tabla, (table) => { table.timestamp(columna).nullable(); });
    }
  }

  if (!(await knex.schema.hasColumn('deliverables', 'work_status'))) {
    await knex.schema.alterTable('deliverables', (table) => {
      table.string('work_status', 30).notNullable().defaultTo('pendiente');
    });
  }
  // Lo que ya se le entregó al cliente estaba hecho. No se sella «revisado»:
  // eso nadie lo registró.
  await knex('deliverables').where({ status: 'entregado', work_status: 'pendiente' })
    .update({ work_status: 'completado' });

  if (!(await knex.schema.hasTable('work_files'))) {
    await knex.schema.createTable('work_files', (table) => {
      table.increments('id').primary();
      // De uno de los dos, nunca de ambos: lo garantiza `workItemService`.
      table.integer('deliverable_id').unsigned().nullable()
        .references('id').inTable('deliverables').onDelete('CASCADE');
      table.integer('task_id').unsigned().nullable()
        .references('id').inTable('tasks').onDelete('CASCADE');
      table.string('filename', 255).notNullable();
      table.string('original_name', 255).notNullable();
      table.string('mime_type', 150).nullable();
      table.integer('size').unsigned().nullable();
      table.integer('uploaded_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('created_at').defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('work_files');

  // `revisado` no existía: sin esto la tarea quedaría en un estado sin columna.
  await knex('tasks').where({ status: 'revisado' }).update({ status: 'completado' });

  if (await knex.schema.hasColumn('deliverables', 'work_status')) {
    await knex.schema.alterTable('deliverables', (table) => { table.dropColumn('work_status'); });
  }
  for (const tabla of TABLAS) {
    for (const columna of [...MONTOS, ...FECHAS]) {
      if (!(await knex.schema.hasColumn(tabla, columna))) continue;
      await knex.schema.alterTable(tabla, (table) => { table.dropColumn(columna); });
    }
    for (const columna of PERSONAS) {
      if (!esPropia(tabla, columna) || !(await knex.schema.hasColumn(tabla, columna))) continue;
      await knex.schema.alterTable(tabla, (table) => {
        table.dropForeign(columna);
        table.dropColumn(columna);
      });
    }
  }
}
