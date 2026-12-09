/**
 * `whatsapp_messages.outbound_via` — por qué camino salió un mensaje nuestro.
 *
 * `sent_by` ya decía QUIÉN lo mandó desde el panel, y nulo significaba dos
 * cosas distintas que no se podían separar: lo mandó **Avan**, o es el **eco**
 * de un asesor contestando desde la app de WhatsApp Business (modo
 * coexistencia, ver `recordOutboundEcho`). Mientras fueran indistinguibles,
 * cualquier pantalla que quisiera nombrar al autor tenía que escribir "Avan o
 * app de WhatsApp" —que es honesto y no sirve para nada— o afirmar "Avan" y
 * hacer pasar por automática una respuesta humana.
 *
 * Importa ahora porque la hoja «Mensajes» del exportable publica una columna
 * «Quién lo envió» que marketing lee para saber si al lead lo atendió una
 * persona. Con los dos casos colapsados, la columna no puede contestar eso.
 *
 * La columna es **nullable y no se rellena**: los mensajes anteriores no tienen
 * con qué distinguirse, y adivinarlo —por ejemplo, dando por eco todo saliente
 * sin autor de cierta fecha— sería inventar el dato que esto viene a registrar.
 * Nulo es "no se sabe por qué camino salió", y la hoja lo escribe como "Avan"
 * diciendo en su hoja de lectura que antes de esta fecha podía ser un eco. Es
 * la misma decisión que las columnas de Smart+, que nacen vacías porque el dato
 * histórico no está en ningún lado.
 *
 * Es `varchar` y no un `enum` de MySQL porque esto crece —un inbox del
 * proveedor, un envío programado— y agregarle un valor a un enum es un
 * `ALTER TABLE` sobre una tabla que se escribe en cada mensaje.
 */
export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional, así que una migración
  // que muere a mitad tiene que poder volver a correr.
  if (!(await knex.schema.hasColumn('whatsapp_messages', 'outbound_via'))) {
    await knex.schema.alterTable('whatsapp_messages', (table) => {
      table.string('outbound_via', 20).nullable();
    });
  }
}

/** Simétrico, y tolerante a un `up()` que no llegó a agregar la columna. */
export async function down(knex) {
  if (await knex.schema.hasColumn('whatsapp_messages', 'outbound_via')) {
    await knex.schema.alterTable('whatsapp_messages', (table) => {
      table.dropColumn('outbound_via');
    });
  }
}
