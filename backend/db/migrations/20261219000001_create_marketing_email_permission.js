/**
 * `marketing.email` — escribir y mandar campañas de correo.
 *
 * Permiso propio y no `campaigns.view`, aunque los dos sean trabajo de
 * marketing: aquel son cifras agregadas de inversión y se mira, y esto
 * **escribe a los clientes** con el nombre de la empresa arriba. Mientras
 * fueran el mismo permiso, dárselo a alguien para que revise el gasto de los
 * anuncios le daría además la lista entera de correos y el botón de mandarle
 * algo a todos. Es el mismo reparto que hizo `campaigns.messages`, que se
 * separó de `campaigns.view` por exactamente esta razón.
 *
 * Tampoco es `notices.send`: eso le suena al equipo en el bolsillo y esto sale
 * hacia afuera, a gente que no trabaja acá. Un aviso mal escrito se corrige
 * con otro; un correo mandado, mandado está.
 *
 * **No se siembra a nadie** y es a propósito, al revés que casi todos los
 * permisos nuevos de este panel (`projects.pay` a quien ya ve importes,
 * `reports.general` a quien ya tenía Finanzas). Aquellos abren una pantalla
 * que muestra algo que esa persona ya podía ver por otro lado, así que nadie
 * pasaba a ver nada nuevo al desplegar. Esto no muestra: manda, y sembrarlo
 * por parecido dejaría el botón de escribirle a toda la base en manos de quien
 * no pidió esa responsabilidad. Se da desde Roles y Permisos, que es donde se
 * ve a quién se le está dando.
 *
 * El precio está asumido: al desplegar, la pantalla no le aparece a nadie
 * —ni al administrador, que lo tiene todo por tener todos los permisos de su
 * rol pero no este, que acaba de nacer— y hay que entrar a dárselo. Es el
 * mismo primer día que el filtro de "cada quien ve sus leads", y por eso queda
 * dicho acá y en el README en vez de descubrirse buscando una pantalla que no
 * está.
 */
const PERMISO = {
  key: 'marketing.email',
  label: 'Email marketing (escribir y enviar campañas de correo)'
};

export async function up(knex) {
  // Reintentable: en MySQL el DDL no es transaccional y una migración que
  // murió a la mitad se vuelve a correr.
  const existe = await knex('permissions').where({ key: PERMISO.key }).first();
  if (existe) return;
  await knex('permissions').insert(PERMISO);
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
