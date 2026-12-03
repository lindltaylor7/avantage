/**
 * `schedules.manage` — el módulo de Horarios del equipo.
 *
 * «Mi Horario» no lleva permiso porque es la jornada de cada quien sobre sí
 * mismo. Ver y editar la de OTRA persona es otra cosa: es administración del
 * panel, se hace sobre datos ajenos y tiene que poder darse y quitarse. De ahí
 * un permiso propio — y, como todos, un botón propio en el menú lateral.
 *
 * Se siembra a quien ya administra el panel (`roles.manage`), que es el mismo
 * criterio con el que se repartieron los Avisos al equipo: quien crea las
 * cuentas y reparte los permisos es quien organiza los horarios. No se siembra
 * a `leads.manage_all`, que administra el área COMERCIAL y no al personal.
 */
const PERMISO = {
  key: 'schedules.manage',
  label: 'Horarios del equipo (ver y editar el de cualquiera)'
};
const YA_ADMINISTRA = 'roles.manage';

export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional y una migración que
  // murió a la mitad se vuelve a correr.
  const existe = await knex('permissions').where({ key: PERMISO.key }).first();
  if (existe) return;
  const [permissionId] = await knex('permissions').insert(PERMISO);

  const previos = await knex('permissions').where({ key: YA_ADMINISTRA }).pluck('id');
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
