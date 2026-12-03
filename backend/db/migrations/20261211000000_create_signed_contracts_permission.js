/**
 * `contracts.signed` — el módulo de Contratos Firmados.
 *
 * Es el archivo de lo que volvió firmado: todos los documentos que se suben
 * desde el botón «📝 Contrato firmado» de la ficha del lead, en una sola
 * pantalla, con la pregunta que no se podía contestar abriendo fichas de a una
 * ("¿a qué venta cerrada le falta su contrato?").
 *
 * Tiene permiso propio y no se cuelga de `contracts.manage` porque son dos
 * trabajos distintos: aquel es para EMITIR contratos —la plantilla, las
 * cláusulas, los importes— y esto es mirar los que volvieron. Es la misma
 * razón por la que subir el firmado nunca pidió `contracts.manage` sino el
 * permiso del funnel. Y cada permiso es un botón del menú lateral.
 *
 * Se copia de entrada a dos juegos de roles, y no a uno:
 *
 *  - quien **emite** los contratos (`contracts.manage`), que es quien persigue
 *    las firmas que faltan;
 *  - quien **administra el área comercial** (`leads.manage_all`), que es el
 *    único que ve todos los leads y por lo tanto el único que ve el archivo
 *    completo — el mismo criterio del Reporte de Leads y del de Setters.
 *
 * El archivo reusa la visibilidad del funnel, así que a quien no tenga leads a
 * su nombre la pantalla le sale corta y lo dice (`scope`), en vez de parecer
 * rota. Repartirlo más allá de esos dos es una decisión del equipo y no de una
 * migración.
 */
const PERMISO = {
  key: 'contracts.signed',
  label: 'Contratos Firmados (archivo de lo firmado)'
};

/** Los permisos cuyos dueños ya hacen este trabajo. */
const YA_LO_HACEN = ['contracts.manage', 'leads.manage_all'];

export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional y una migración que
  // murió a la mitad se vuelve a correr.
  const existe = await knex('permissions').where({ key: PERMISO.key }).first();
  if (existe) return;
  const [permissionId] = await knex('permissions').insert(PERMISO);

  const previos = await knex('permissions').whereIn('key', YA_LO_HACEN).pluck('id');
  if (previos.length === 0) return;

  const roles = await knex('role_permissions').whereIn('permission_id', previos).distinct('role_id');
  for (const { role_id: roleId } of roles) {
    await knex('role_permissions').insert({ role_id: roleId, permission_id: permissionId });
  }

  // Las excepciones de una persona cuentan igual que su rol: quien tiene el
  // permiso otorgado a mano hace el mismo trabajo.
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
