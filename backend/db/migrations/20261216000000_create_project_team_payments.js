/**
 * `project_team_payments` — cuánto se le va a pagar a cada persona que
 * TRABAJA un proyecto: al líder y a cada colaborador.
 *
 * Es una tabla propia y no unas columnas en `project_collaborators`, por dos
 * razones que se ven apenas se abre un proyecto: el **líder no está en esa
 * tabla** (vive en `projects.leader_id`), así que la mitad del equipo no
 * tendría dónde guardar su monto; y lo que se acuerda pagarle a alguien
 * sobrevive a que lo saquen del equipo —es un compromiso ya tomado—, mientras
 * que una columna en la tabla pivote se va con la fila el día que se quita al
 * colaborador. Acá quitarlo deja su acuerdo a la vista para resolverlo.
 *
 * **No es lo mismo que el acuerdo de `finance_salaries`**, que ya existía y es
 * por proyecto (uno solo, 409 si se repite): aquel es cuánto se le paga a
 * quien CONSIGUIÓ el lead —una comisión de venta, como la de la setter—, y
 * esto es cuánto se le paga a quien HACE el trabajo, que son varias personas y
 * dos papeles distintos. Mezclarlos obligaría a levantar el único por proyecto
 * y entonces «el acuerdo del proyecto» dejaría de poder consultarse: habría
 * que saber cuál de las filas es la del vendedor.
 *
 * Lo que esta tabla guarda es el **compromiso**, no la plata que salió. Esa
 * distinción es la misma que `finance_salaries` hace entre `acuerdo` y `pago`,
 * y por eso nada de acá entra en `getOverview()`: contar un compromiso como
 * egreso descontaría del Balance Neto en Caja dinero que todavía está en la
 * cuenta. El desembolso se registra en Finanzas → Salarios, que es donde tiene
 * su estado, su cuenta y sus comprobantes.
 *
 * **El papel (líder / colaborador) NO se guarda**: se deriva en cada lectura
 * del equipo que el proyecto tiene en ese momento, igual que `is_locked` de un
 * hito o el porcentaje de un pago de la planilla. Guardado, el día que el
 * equipo cambie de líder la fila seguiría diciendo el papel viejo y las dos
 * mitades de la misma pantalla se contradecirían.
 *
 * El importe se guarda **en positivo**, al revés que `finance_salaries.monto`:
 * acá no hay un libro que cuadrar con signos —no es un asiento contable— y un
 * número negativo en una pantalla que dice «se le va a pagar» solo se lee mal.
 *
 * Sin columna de moneda: todo es soles, y una columna que siempre dice lo
 * mismo solo da la oportunidad de declarar una divisa que no es la del número
 * (la misma razón por la que `PURCHASE_CURRENCY` va fija en la CAPI de Meta).
 */
export async function up(knex) {
  // En MySQL el DDL no es transaccional: toda migración tiene que poder
  // reintentarse después de morir a la mitad.
  if (await knex.schema.hasTable('project_team_payments')) return;

  await knex.schema.createTable('project_team_payments', (table) => {
    table.increments('id').primary();

    // CASCADE las dos: un acuerdo de pago no significa nada sin el proyecto
    // al que pertenece ni sin la persona a la que se le paga, y de él no
    // cuelga trabajo de nadie más (al revés que el contrato firmado, que es
    // lo único que un lead no puede volver a generar).
    table.integer('project_id').unsigned().notNullable()
      .references('id').inTable('projects').onDelete('CASCADE');
    table.integer('user_id').unsigned().notNullable()
      .references('id').inTable('users').onDelete('CASCADE');

    // Positivo. 12,2 es el mismo tamaño con el que el resto del sistema
    // guarda importes.
    table.decimal('amount', 12, 2).notNullable();
    // Por qué ese monto: «40% del total», «incluye las correcciones». Es el
    // único sitio donde queda escrito lo que se habló.
    table.string('notes', 500).nullable();

    // Quién lo fijó y cuándo. Sale de la sesión y nunca de un campo del
    // formulario, igual que el autor de un alta manual de lead o el
    // `updated_by` de un horario: es lo único que contesta por qué alguien
    // tiene un monto que no recuerda haber acordado.
    table.integer('created_by').unsigned().nullable()
      .references('id').inTable('users').onDelete('SET NULL');
    table.integer('updated_by').unsigned().nullable()
      .references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('created_at').defaultTo(knex.fn.now());
    table.timestamp('updated_at').defaultTo(knex.fn.now());

    // Un monto por persona y por proyecto: dos filas de la misma persona en
    // el mismo proyecto son dos cifras peleando por ser la que se le paga.
    table.unique(['project_id', 'user_id']);
    table.index('project_id');
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('project_team_payments');
}
