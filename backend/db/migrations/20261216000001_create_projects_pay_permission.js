/**
 * `projects.pay` — ver y asignar cuánto se le paga a cada persona que trabaja
 * un proyecto.
 *
 * Permiso propio y no `projects.view`, y la razón es la regla que gobierna
 * todo el módulo: **en Proyectos no se muestran importes** —ni en la lista, ni
 * en el detalle, ni en sus avisos— porque el dinero se consulta en Finanzas,
 * que tiene su propio permiso. Lo que se agrega acá es dinero, así que sin un
 * permiso aparte la pantalla le mostraría a cualquiera que lleva un proyecto
 * cuánto cobran sus compañeros. Con él, el detalle del proyecto se ve
 * exactamente como hoy para quien no lo tenga.
 *
 * Tampoco es `finance.view`: eso abre el módulo entero —ingresos, egresos,
 * comisiones, la planilla—, y quién decide cuánto se le paga al equipo de un
 * proyecto es quien coordina los proyectos, que no tiene por qué ver la caja.
 * Es el mismo reparto que hizo `collections.view`: perseguir el cobro sin dar
 * acceso al dinero.
 *
 * Se siembra a quien ya tiene `finance.view`, por el mismo criterio con el que
 * se repartió `reports.general`: es quien hoy puede ver importes, así que
 * nadie pasa a ver algo que antes no veía. A quien coordine proyectos se le da
 * desde Roles y Permisos.
 */
const PERMISO = {
  key: 'projects.pay',
  label: 'Pagos al equipo del proyecto (ver y asignar montos)'
};
const YA_VE_IMPORTES = 'finance.view';

export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional y una migración que
  // murió a la mitad se vuelve a correr.
  const existe = await knex('permissions').where({ key: PERMISO.key }).first();
  if (existe) return;
  const [permissionId] = await knex('permissions').insert(PERMISO);

  const previos = await knex('permissions').where({ key: YA_VE_IMPORTES }).pluck('id');
  if (previos.length === 0) return;

  const roles = await knex('role_permissions').whereIn('permission_id', previos).distinct('role_id');
  for (const { role_id: roleId } of roles) {
    await knex('role_permissions').insert({ role_id: roleId, permission_id: permissionId });
  }

  // Las excepciones de una persona cuentan igual que su rol.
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

export async function down(knex) {
  const ids = await knex('permissions').where({ key: PERMISO.key }).pluck('id');
  if (ids.length === 0) return;
  await knex('role_permissions').whereIn('permission_id', ids).del();
  if (await knex.schema.hasTable('user_permissions')) {
    await knex('user_permissions').whereIn('permission_id', ids).del();
  }
  await knex('permissions').whereIn('id', ids).del();
}
