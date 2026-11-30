/**
 * `booking_advisors`: el banco de horas libres, o sea en qué calendarios puede
 * agendar Avan.
 *
 * Hasta el 30/11/2026 era UNA persona y vivía en el `.env`
 * (`GOOGLE_BOOKING_ADVISOR_USER_ID`, por defecto el usuario 1): el bot cruzaba
 * SU horario semanal con SU Google Calendar y todas las reuniones del equipo
 * caían en su agenda. Con un segundo closer eso falla de las dos maneras
 * posibles —la agenda de uno se llena mientras las horas libres del otro no
 * existen para nadie— y ninguna de las dos se ve: el bot sigue ofreciendo
 * horarios y agendando sin que nada falle.
 *
 * **Una tabla y no una lista derivada del permiso.** El área comercial se
 * define por permiso (`leads.view` / `setter.view`) justamente para que los
 * roles que el equipo cree entren solos, pero acá eso sería un arma: de esta
 * lista depende EN QUÉ CALENDARIO AJENO se crea un evento, y por permiso
 * entrarían también los administradores —que lo tienen por tenerlos todos— y
 * la gente de Marketing, que ve el funnel para medir campañas. Es el mismo
 * problema que ya tenía el desplegable de asignación de leads (de ahí
 * `worksLeads()`), pero con una consecuencia peor: un lead asignado por error
 * se reasigna, una reunión agendada en el calendario de otra persona ya le
 * ocupó la hora y le avisó al cliente.
 *
 * **La fila es la decisión de una persona, no un efecto de otra cosa.** Que
 * alguien conecte su Google Calendar —cosa que hace para que le agenden a
 * mano, o para el calendario de Entregables— no puede meterlo solo en la cola
 * del bot.
 *
 * `user_id` es ÚNICO: dos filas del mismo closer no significarían nada
 * distinto y lo harían contar dos veces al repartir por carga. Va en CASCADE
 * porque un closer que se borra del panel no tiene calendario que ofrecer.
 *
 * `position` es solo el desempate determinista del reparto (ver
 * `pickAdvisorForSlot`): el criterio de negocio es la carga, pero sin un orden
 * estable dos lecturas seguidas de la misma agenda podrían atribuirle la misma
 * hora a personas distintas, y entonces el bloque que el lead ve en pantalla
 * no sería el que se le reserva.
 *
 * La migración **siembra al asesor que hoy tiene el `.env`**, y eso no es un
 * detalle de comodidad: con la tabla vacía el banco no tiene a nadie, y el bot
 * dejaría de agendar en el mismo despliegue que vino a agendar con más gente.
 * El valor por defecto tiene que ser el comportamiento de hoy, igual que en
 * `notification_routing` (un tipo sin filas va a todos).
 */

/**
 * El asesor que hoy recibe todas las reuniones, leído del mismo sitio del que
 * lo lee el bot. La lista de nombres NO se congela acá: se siembra el id que
 * ese entorno tenga configurado, que es el único que es cierto en él.
 */
function asesorActual() {
  const id = Number(process.env.GOOGLE_BOOKING_ADVISOR_USER_ID) || 1;
  return Number.isInteger(id) && id > 0 ? id : 1;
}

export async function up(knex) {
  if (!(await knex.schema.hasTable('booking_advisors'))) {
    await knex.schema.createTable('booking_advisors', (table) => {
      table.increments('id').primary();
      table.integer('user_id').unsigned().notNullable().unique()
        .references('id').inTable('users').onDelete('CASCADE');
      /*
       * Hoy la pantalla solo mete y saca closers del banco, así que esta
       * columna nace siempre en `true`. Existe para que pausar a uno sin
       * sacarlo —de vacaciones, de licencia— sea un interruptor y no un
       * borrado: sacado y vuelto a meter, pierde su sitio en el orden del
       * banco. `roster()` ya filtra por ella, así que el día que haga falta es
       * una casilla en la pantalla y nada más.
       */
      table.boolean('enabled').notNullable().defaultTo(true);
      table.integer('position').notNullable().defaultTo(0);
      // Quién lo metió al banco. Es una decisión sobre la agenda de otra
      // persona, así que tiene que poder preguntársele a alguien (misma razón
      // que `created_by` en `scheduled_meetings`).
      table.integer('added_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.timestamp('updated_at').defaultTo(knex.fn.now());
    });
  }

  /*
   * La siembra es idempotente y condicionada a que el usuario exista: la clave
   * foránea rechazaría un id que no está, y en MySQL el DDL no es
   * transaccional, así que una migración que muere acá dejaría la tabla creada
   * y a sí misma sin registrar — el reintento tiene que poder pasar por encima.
   */
  const userId = asesorActual();
  const existe = await knex('users').where({ id: userId }).first();
  if (existe) {
    const yaEsta = await knex('booking_advisors').where({ user_id: userId }).first();
    if (!yaEsta) {
      await knex('booking_advisors').insert({ user_id: userId, enabled: true, position: 0 });
    }
  } else {
    console.warn(`⚠️ [booking_advisors] El usuario ${userId} de GOOGLE_BOOKING_ADVISOR_USER_ID no existe: el banco de horas nace vacío y hay que marcar a los closers en "Mi Disponibilidad".`);
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('booking_advisors');
}
