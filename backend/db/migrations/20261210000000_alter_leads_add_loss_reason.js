/**
 * Agrega `leads.loss_reason` / `loss_reason_at` / `loss_reason_by`: POR QUÉ se
 * perdió un lead.
 *
 * Es la columna que `lossStage.js` dejó anunciada cuando partió la pérdida en
 * tres cajones: ese módulo contesta DÓNDE se perdió (la etapa «Perdido» del
 * Funnel de Ventas o «No Califica / Sin Resp.» del Setter Funnel) y dejaba
 * dicho que el motivo «no existe todavía en ninguna columna, así que no se
 * puede derivar sin inventarlo». Sin él, los 199 perdidos de ventas y los 713
 * descartados del setter (corte del 26/11/2026) son un número y nada más: no se
 * puede decir si el anuncio trae gente que no puede pagar, gente que entró por
 * error o gente que compra el semestre que viene, y a cada una se le responde
 * distinto.
 *
 * **Catálogo cerrado en el código y no una tabla de motivos.** Es la diferencia
 * con las columnas del funnel, que sí son una tabla: aquellas las crea el
 * equipo y sus claves se generan solas, mientras que estos cuatro motivos son
 * vocabulario del dominio —de ellos cuelga poder comparar un anuncio contra
 * otro— y una lista que cada quien puede ampliar sobre la marcha vuelve a
 * convertir el campo en texto libre con otro nombre. Si mañana hacen falta
 * cinco, se agregan en `backend/services/lossReason.js` (y en su espejo
 * `src/lossReason.js`, que el test compara) sin tocar el esquema.
 *
 * Por eso es `varchar` y no un `enum` de MySQL, por la misma razón que
 * `scheduled_meetings.attendance` y `meeting_quality`: agregarle un valor a un
 * enum es un `ALTER TABLE` sobre una tabla en uso.
 *
 * Nace **vacía** y no hay backfill, y eso es la respuesta correcta y no una
 * tarea a medias: nadie registró el motivo de los leads que ya están perdidos,
 * y rellenarlo con el más común inventaría el dato justo en la columna que
 * existe para no tener que adivinarlo. El vacío es el quinto estado —«nadie lo
 * registró»—, igual que en `leads.qualified` y en la asistencia a la reunión.
 *
 * `loss_reason_by` va en SET NULL: el motivo lo escribió una persona y sigue
 * valiendo cuando esa persona se va del panel; lo que se pierde es a quién
 * preguntarle.
 */
export async function up(knex) {
  const tiene = async (columna) => knex.schema.hasColumn('leads', columna);

  if (!(await tiene('loss_reason'))) {
    await knex.schema.alterTable('leads', (table) => {
      table.string('loss_reason', 40).nullable();
    });
  }

  if (!(await tiene('loss_reason_at'))) {
    await knex.schema.alterTable('leads', (table) => {
      table.timestamp('loss_reason_at').nullable();
    });
  }

  if (!(await tiene('loss_reason_by'))) {
    await knex.schema.alterTable('leads', (table) => {
      table.integer('loss_reason_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
    });
  }
}

/*
 * Simétrico con el `up()`: cada columna se quita solo si está. Un `down()` que
 * asume el estado completo no se puede correr después de un `up()` que murió a
 * la mitad, que es lo único para lo que existe.
 */
export async function down(knex) {
  for (const columna of ['loss_reason_by', 'loss_reason_at', 'loss_reason']) {
    if (await knex.schema.hasColumn('leads', columna)) {
      await knex.schema.alterTable('leads', (table) => {
        table.dropColumn(columna);
      });
    }
  }
}
