/**
 * El aviso "llegó un lead por formulario" nace repartido a los perfiles
 * comerciales.
 *
 * Es el aviso nuevo de `formLeadNotice.js`: hasta ahora el lead que llenaba un
 * formulario de Meta, el de TikTok o el evaluador de la web se daba de alta, se
 * repartía y ahí terminaba — nadie se enteraba hasta entrar a mirar el tablero.
 * Al contacto que escribe por WhatsApp, en cambio, el bot le avisa de todo, así
 * que se atiende en minutos mientras el de formulario —la mayoría de lo que
 * entra por anuncios— podía pasar la tarde sin que nadie lo llamara.
 *
 * **Es el único tipo que se siembra ya acotado**, y puede hacerlo precisamente
 * porque nace con la función: nadie lo estaba recibiendo antes, así que
 * repartirlo no le quita un aviso a nadie. Para los diecisiete tipos anteriores
 * el valor por defecto tiene que seguir siendo "para todos" —un tipo sin filas
 * en `notification_routing`—, porque ahí cualquier siembra le estaría quitando
 * a alguien un aviso que ya venía recibiendo, que es como se deja a medio
 * equipo sin enterarse de nada al desplegar.
 *
 * El criterio es el NOMBRE del rol y no un permiso, igual que `worksLeads()` en
 * `src/data/leadRoles.js`: no hay ningún permiso que signifique "trabaja
 * leads" —`leads.view` y `setter.view` los tienen también los administradores,
 * que los tienen por tenerlos todos, y Marketing, que ve el funnel para medir
 * campañas—, así que preguntar por el permiso devolvería el panel entero y el
 * reparto no significaría nada.
 *
 * Las raíces se **repiten acá congeladas** en vez de importarse de
 * `formLeadNotice.js`, por la misma razón por la que una migración no importa
 * una lista de columnas: esa lista crece, y una migración ya aplicada no puede
 * cambiar de significado porque alguien le agregó una palabra a una constante
 * meses después. Lo que esta migración afirma es a qué perfiles iba este aviso
 * el día que se encendió.
 *
 * Si NINGÚN rol del panel se llama de forma comercial, **no se siembra nada** y
 * el aviso queda "para todos". Es el respaldo correcto: sin filas el aviso le
 * llega al equipo entero y alguien lo acota desde `/admin/avisos → Quién recibe
 * qué`, mientras que sembrar una lista vacía lo dejaría sin público y el aviso
 * nuevo no lo vería nadie — encendido y silencioso, que es el peor de los dos
 * estados.
 *
 * Y tampoco se siembra si esos perfiles **no tienen una sola cuenta**, que es
 * el mismo agujero por la otra puerta: `audienceUserIds()` devuelve una lista
 * VACÍA —que es "no le toca a nadie", distinto de `null`— así que el aviso se
 * crearía, no le saldría el push a ningún teléfono y la campana se lo
 * esconderÍa a todos, incluido quien podría arreglarlo. Pasa de verdad: en un
 * entorno recién sembrado la única cuenta es el Administrador, que
 * deliberadamente NO es un perfil comercial. Alcanza con que UNA de las
 * cuentas sea comercial para sembrar los perfiles comerciales enteros: así el
 * setter que entre el mes que viene queda cubierto sin tocar nada.
 *
 * Es un INSERT idempotente (`onConflict().ignore()` sobre el único de
 * `type, role_id`), así que se puede reintentar tal cual: en MySQL el DDL no es
 * transaccional y toda migración tiene que poder correrse dos veces.
 */

/** La clave del aviso. Congelada: es la que existía el día de esta migración. */
const FORM_LEAD_NOTICE_TYPE = 'form_lead_received';

/**
 * Las raíces de nombre de rol que trabajan leads, congeladas (ver arriba).
 * Se buscan palabra por palabra y por su comienzo, así que "Setter Junior",
 * "Ejecutivo Comercial" y los plurales entran solos; "Ventanilla" no es
 * "Ventas".
 */
const SALES_ROLE_WORDS = ['setter', 'closer', 'comercial', 'ventas', 'vendedor'];

function esRolComercial(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((palabra) => SALES_ROLE_WORDS.some((raiz) => palabra.startsWith(raiz)));
}

export async function up(knex) {
  if (!(await knex.schema.hasTable('notification_routing'))) return;
  if (!(await knex.schema.hasTable('roles'))) return;

  const roles = await knex('roles').select('id', 'name');
  const comerciales = roles.filter((rol) => esRolComercial(rol.name));

  if (comerciales.length === 0) {
    console.warn('⚠️ [Migración] Ningún perfil del panel se llama de forma comercial: '
      + '"Llegó un lead por formulario" queda para todo el equipo. Se acota en /admin/avisos.');
    return;
  }

  // Perfiles comerciales que hoy no tienen una sola cuenta: sembrarlos dejaría
  // el aviso encendido y sin público (ver la cabecera).
  const conCuenta = await knex('users')
    .whereIn('role_id', comerciales.map((rol) => rol.id))
    .count('* as total')
    .first();

  if (Number(conCuenta?.total || 0) === 0) {
    console.warn('⚠️ [Migración] Los perfiles comerciales no tienen ninguna cuenta todavía: '
      + '"Llegó un lead por formulario" queda para todo el equipo para que no quede sin público. '
      + 'Se acota en /admin/avisos cuando el equipo esté cargado.');
    return;
  }

  await knex('notification_routing')
    .insert(comerciales.map((rol) => ({ type: FORM_LEAD_NOTICE_TYPE, role_id: rol.id })))
    .onConflict(['type', 'role_id'])
    .ignore();

  console.log(`✅ [Migración] "Llegó un lead por formulario" va a ${comerciales.length} perfil(es): `
    + comerciales.map((rol) => rol.name).join(', ') + '.');
}

/**
 * Borra solo las filas de ESTE tipo, que son las que esta migración escribió.
 *
 * Devolverlo a "para todos" es el estado anterior exacto —el aviso no existía,
 * así que no tenía reparto— y no rompe nada: un tipo sin filas lo ve el equipo
 * entero. No se puede distinguir una fila sembrada acá de una que alguien
 * agregó después desde la pantalla, pero el daño de borrarla es que el aviso
 * se vea de más, nunca de menos.
 */
export async function down(knex) {
  if (!(await knex.schema.hasTable('notification_routing'))) return;
  await knex('notification_routing').where({ type: FORM_LEAD_NOTICE_TYPE }).del();
}
