/**
 * `bot_conversations`: hasta dónde llegó cada conversación del bot.
 *
 * `whatsapp_bot_sessions` solo guarda el paso ACTUAL, y se borra al reiniciar:
 * con ella se sabe dónde está alguien hoy, pero no cuántos vieron horarios la
 * semana pasada y no eligieron ninguno. Los eventos que lo dirían viven en la
 * bitácora en memoria, que se pierde en cada despliegue.
 *
 * Es UNA fila por conversación con la hora de cada hito, y no una tabla de
 * eventos: cada hito interesa solo la primera vez, así que repetirlo no puede
 * contar dos veces a nadie, y el embudo se lee sin agrupar.
 *
 * No hay backfill: el recorrido de las conversaciones anteriores no quedó
 * escrito en ningún lado, y deducirlo del texto de los mensajes sería inventar
 * el dato con el que se va a decidir qué cambiar del bot.
 *
 * `wa_id` va sin llave foránea por lo mismo que en `bot_quality_events`: hay
 * conversaciones sin ficha. Los índices van DENTRO del `createTable`, así el
 * `hasTable` es toda la guarda que hace falta para reintentarla.
 */
export async function up(knex) {
  if (!(await knex.schema.hasTable('bot_conversations'))) {
    await knex.schema.createTable('bot_conversations', (table) => {
      table.increments('id').primary();
      table.string('wa_id', 30).notNullable();

      // `datetime` y no `timestamp`: en MySQL sin
      // `explicit_defaults_for_timestamp`, la primera columna timestamp se
      // reescribe sola en cada UPDATE y el inicio dejaría de ser el inicio.
      table.datetime('started_at').notNullable();
      table.datetime('replied_at').nullable();
      table.datetime('profiled_at').nullable();
      table.datetime('offered_at').nullable();
      table.datetime('picked_at').nullable();
      table.datetime('booked_at').nullable();

      table.datetime('price_asked_at').nullable();
      table.datetime('handed_off_at').nullable();
      table.datetime('closed_at').nullable();
      table.string('closed_reason', 30).nullable(); // no_interesado | no_califica | pospuesto

      // Turnos que contestó la IA y turnos que contestó el guion fijo.
      table.integer('llm_turns').unsigned().notNullable().defaultTo(0);
      table.integer('fallback_turns').unsigned().notNullable().defaultTo(0);

      table.index('started_at');
      table.index(['wa_id', 'started_at']);
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('bot_conversations');
}
