/**
 * `campaigns.messages` — leer el historial de conversaciones de los leads.
 *
 * Es lo que habilita la hoja "Mensajes" del exportable de Campañas y el puente
 * de lectura `GET /api/campaigns/lead-messages`: la conversación completa de
 * cada lead, del primer mensaje al último, que es lo que marketing necesita
 * para cruzar lo que escribe un contacto contra el anuncio que lo trajo.
 *
 * **Tiene permiso propio y no entra con `campaigns.view`**, aunque hoy se le
 * siembre a exactamente los mismos perfiles. La razón es que son dos cosas
 * distintas: `campaigns.view` son cifras agregadas de inversión y de
 * resultados, y esto son conversaciones privadas de clientes leídas de corrido.
 * Mientras fueran el mismo permiso, el día que haya que dárselo a alguien para
 * que mire el gasto se le estarían dando además todos los chats, y no habría
 * forma de separarlo sin quitarle la pantalla entera. Es la misma razón por la
 * que `leads.report` no entró con `leads.view` y `contracts.signed` no entró
 * con `contracts.manage`: cada permiso es un botón, no un paquete de pantallas.
 *
 * Se SIEMBRA a quien ya ve Campañas para que nada cambie al desplegar: quien
 * venía bajando el exportable lo sigue bajando igual, ahora con la hoja nueva.
 * Al revés —naciendo vacío— el despliegue que trae la función la entregaría
 * apagada y sin que nadie se entere de que existe, que es la forma más común
 * de que una función nueva no se use nunca. Es el mismo criterio con el que la
 * migración del banco de closers siembra el asesor del `.env`.
 *
 * No amplía la visibilidad de nada: el exportable y el puente entregan las
 * conversaciones de los leads que ya salen en el reporte de Campañas, y ese
 * reporte no cambia con esta migración.
 */
const PERMISO = {
  key: 'campaigns.messages',
  label: 'Campañas: historial de conversaciones por lead'
};
const YA_VE_CAMPANAS = 'campaigns.view';

export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional, así que una migración
  // que muere a mitad tiene que poder volver a correr. Acá no hay DDL, pero el
  // insert del permiso sí se duplicaría.
  const existe = await knex('permissions').where({ key: PERMISO.key }).first();
  if (existe) return;

  const [permissionId] = await knex('permissions').insert(PERMISO);

  const previos = await knex('permissions').where({ key: YA_VE_CAMPANAS }).pluck('id');
  if (previos.length === 0) return;

  const roles = await knex('role_permissions').whereIn('permission_id', previos).distinct('role_id');
  for (const { role_id: roleId } of roles) {
    await knex('role_permissions').insert({ role_id: roleId, permission_id: permissionId });
  }

  /*
   * Y las excepciones personales: a alguien se le pudo haber dado Campañas sin
   * que su rol lo tenga, y si no se copia acá ese alguien perdería la hoja de
   * mensajes sin que nadie se lo haya quitado.
   */
  if (await knex.schema.hasTable('user_permissions')) {
    const personas = await knex('user_permissions')
      .whereIn('permission_id', previos)
      .where({ granted: true })
      .distinct('user_id');
    for (const { user_id: userId } of personas) {
      await knex('user_permissions').insert({ user_id: userId, permission_id: permissionId, granted: true });
    }
  }
}

/**
 * Simétrico y tolerante a un `up()` que murió a la mitad: si el permiso no
 * está, no hay nada que borrar, y las dos tablas de asignación se limpian por
 * el id del permiso aunque alguna no tenga filas.
 */
export async function down(knex) {
  const ids = await knex('permissions').where({ key: PERMISO.key }).pluck('id');
  if (ids.length === 0) return;
  await knex('role_permissions').whereIn('permission_id', ids).del();
  if (await knex.schema.hasTable('user_permissions')) {
    await knex('user_permissions').whereIn('permission_id', ids).del();
  }
  await knex('permissions').whereIn('id', ids).del();
}
