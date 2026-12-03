/**
 * `contract_parties` — las personas que firman el contrato ADEMÁS del cliente
 * principal.
 *
 * Hay contratos que firman dos o más personas: dos tesistas que hacen la
 * tesis juntos, el asesorado y su apoderado. Hasta ahora el contrato tenía un
 * solo juego de datos (`contracts.client_*`), así que el segundo firmante no
 * figuraba en la comparecencia ni tenía dónde firmar — se agregaba a mano
 * sobre el papel impreso, que es como se pierde.
 *
 * **El cliente principal sigue en `contracts.client_*` y no se muda acá**, y
 * es la decisión que ordena todo lo demás. De esas cinco columnas cuelgan los
 * marcadores del documento, el bloque de firmas, el nombre que muestra el
 * módulo de Documentos y el `client_name` del que tira `normalizeContract()`
 * cuando un contrato no tiene lead. Mudarlas sería reescribir todo eso para
 * ganar simetría, y de paso tocar contratos ya emitidos. Esta tabla guarda
 * **los demás**, y `allClientParties()` en `contractParties.js` devuelve la
 * lista completa para que ningún otro sitio tenga que saber de la asimetría.
 *
 * Es tabla propia y no un JSON en `contracts` por lo mismo que las cláusulas y
 * el cronograma de entregas: son filas, se ordenan, se agregan y se quitan.
 * `position` es el orden en que se imprimen y en que aparecen sus firmas.
 *
 * Los cinco campos son los mismos del cliente principal y **todos son
 * opcionales menos el nombre**: al redactar el contrato se sabe a quién se
 * suma antes que su DNI o su domicilio, y exigirlos de entrada es el camino
 * corto a que la persona no se agregue. Un dato que falte se imprime como una
 * línea para llenar a mano, igual que hoy hace el cliente principal.
 */
export async function up(knex) {
  // En MySQL el DDL no es transaccional: toda migración tiene que poder
  // reintentarse después de morir a la mitad.
  if (await knex.schema.hasTable('contract_parties')) return;

  await knex.schema.createTable('contract_parties', (table) => {
    table.increments('id').primary();
    table.integer('contract_id').unsigned().notNullable()
      .references('id').inTable('contracts').onDelete('CASCADE');
    table.integer('position').unsigned().notNullable();

    // Los mismos anchos que `contracts.client_*`: son el mismo dato de otra
    // persona, y dos límites distintos harían que el mismo domicilio entre en
    // un campo y se corte en el otro.
    table.string('name', 255).notNullable();
    table.string('dni', 30).nullable();
    table.string('address', 255).nullable();
    table.string('email', 255).nullable();
    table.string('phone', 30).nullable();

    table.timestamp('created_at').defaultTo(knex.fn.now());

    // El único acceso es "las partes de este contrato, en su orden".
    table.index(['contract_id', 'position']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('contract_parties');
}
