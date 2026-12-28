/**
 * Crea el rol **Gestor de Proyectos**: quien coordina los proyectos, reparte el
 * trabajo y fija lo que se le paga al equipo.
 *
 * Nace con lo mínimo de ese puesto y **sin nadie adentro**, así que desplegar no
 * le cambia nada a ninguna cuenta. Los permisos son un punto de partida: se
 * ajustan desde Roles y Permisos, y si el equipo ya creó un rol con ese nombre
 * no se le toca nada.
 */
const ROL = {
  name: 'Gestor de Proyectos',
  description: 'Coordina los proyectos: equipo, entregables y pagos al equipo',
  permissions: ['projects.view', 'projects.pay', 'deliverables.view']
};

export async function up(knex) {
  const existente = await knex('roles').where({ name: ROL.name }).first();
  if (existente) return;

  const [roleId] = await knex('roles').insert({ name: ROL.name, description: ROL.description });
  const permisos = await knex('permissions').whereIn('key', ROL.permissions).select('id');
  if (permisos.length > 0) {
    await knex('role_permissions').insert(
      permisos.map((permiso) => ({ role_id: roleId, permission_id: permiso.id }))
    );
  }
}

export async function down(knex) {
  const existente = await knex('roles').where({ name: ROL.name }).first();
  if (!existente) return;
  // Con gente adentro no se borra: `users.role_id` es RESTRICT.
  if (await knex('users').where({ role_id: existente.id }).first()) return;
  await knex('role_permissions').where({ role_id: existente.id }).del();
  await knex('roles').where({ id: existente.id }).del();
}
