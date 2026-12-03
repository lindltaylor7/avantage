/**
 * `work_schedule` — el horario de asistencia de cada persona: en qué bloques
 * de media hora trabaja y si ese rato está **presencial** o **virtual**.
 *
 * Es una tabla propia y no unas columnas en `advisor_availability` aunque las
 * dos sean una grilla semanal de bloques de media hora, porque contestan dos
 * preguntas distintas y las mueve gente distinta:
 *
 *  - `advisor_availability` es "¿cuándo puedo recibir una REUNIÓN?". De ella
 *    cuelgan el banco de horas del bot, el cruce que pinta el Calendario y las
 *    horas que Avan le ofrece a un lead por WhatsApp. Un closer la pinta mucho
 *    más chica que su jornada: son las horas que deja libres para atender.
 *  - `work_schedule` es "¿cuándo trabajo y desde dónde?". No decide nada del
 *    bot ni de la agenda: es el horario de la persona.
 *
 * Mezclarlas haría que pintar la jornada completa le ofreciera al bot ocho
 * horas de reuniones al día, que es exactamente lo contrario de lo que la
 * persona quiso decir.
 *
 * `modality` es **texto y no un enum de MySQL** por la misma razón que
 * `scheduled_meetings.attendance` y `meeting_quality`: esto crece —"híbrido",
 * "campo", "de guardia" son distinciones que el equipo ya hace al hablar— y un
 * enum obliga a un ALTER TABLE sobre una tabla en uso para agregar un valor.
 * Lo que se acepta lo decide `normalizeModality()` en `workSchedule.js`, que
 * es un solo sitio y se puede probar.
 *
 * El único por bloque: un rato es presencial **o** virtual, nunca las dos
 * cosas, así que la clave natural es (persona, día, hora) y la modalidad es el
 * valor. Con la modalidad dentro de la clave, la misma media hora podría
 * quedar guardada dos veces diciendo cosas distintas y nadie sabría cuál vale.
 */
export async function up(knex) {
  // En MySQL el DDL no es transaccional: toda migración tiene que poder
  // reintentarse después de morir a la mitad.
  if (await knex.schema.hasTable('work_schedule')) return;

  await knex.schema.createTable('work_schedule', (table) => {
    table.increments('id').primary();

    // CASCADE: el horario no significa nada sin la persona, y no es un dato
    // del que cuelgue trabajo de nadie más (al revés que el contrato firmado).
    table.integer('user_id').unsigned().notNullable()
      .references('id').inTable('users').onDelete('CASCADE');

    // 0 = lunes ... 6 = domingo, la misma convención de
    // `advisor_availability` y de `src/availabilityGrid.js`. NO es el
    // `getDay()` del navegador, donde 0 es domingo.
    table.integer('day_of_week').unsigned().notNullable();
    // "HH:MM", el INICIO del bloque: el de las 20:30 cubre hasta las 21:00.
    table.string('start_time', 5).notNullable();
    table.string('modality', 20).notNullable();

    table.integer('updated_by').unsigned().nullable()
      .references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('updated_at').defaultTo(knex.fn.now());

    table.unique(['user_id', 'day_of_week', 'start_time']);
    table.index('user_id');
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('work_schedule');
}
