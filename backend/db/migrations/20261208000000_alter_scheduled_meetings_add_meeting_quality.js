/**
 * Una cita **asistida** no es una cita **buena**, y el CRM no sabía decir la
 * diferencia.
 *
 * Desde el 01/11/2026 `scheduled_meetings.attendance` separa la cita agendada
 * de la asistida, que era la fuga grande: un anuncio que trae gente que agenda
 * y no aparece se leía igual que uno que trae gente que se presenta. Pero
 * quedaba la mitad de arriba: de las reuniones que SÍ ocurren, unas son con
 * alguien que tiene tema, fecha de sustentación y presupuesto, y otras con
 * alguien que entró a preguntar. Las dos se contaban como una cita asistida, y
 * con eso el anuncio que trae curiosos puntuales se lee tan bien como el que
 * trae clientes — que es exactamente la decisión que se toma mirando este
 * reporte.
 *
 * Son **tres bandas y un cuarto estado**, por la misma razón que
 * `leads.qualified` y que la banda de viabilidad: `null` es "nadie la
 * registró" y es información, porque separa la reunión que todavía no se
 * evaluó de la que se evaluó y salió mala. Una banda por defecto haría el
 * mismo daño con el signo cambiado — "media" en todas las filas no mide nada,
 * y "baja" acusaría al anuncio de traer gente mala cuando lo que pasa es que
 * nadie la calificó.
 *
 * Lo marca una **persona** y nunca un automatismo: la calidad de una reunión
 * es un juicio de quien estuvo en ella, y no hay ningún dato del que se pueda
 * derivar sin inventarlo. Queda escrito quién y cuándo, para poder
 * preguntarle.
 *
 * Va en la misma tabla y no en una nueva: es un atributo de ESA reunión, nace
 * y muere con ella, y partirlo obligaría a unir dos tablas en cada lectura de
 * la agenda. Es la misma decisión que se tomó con `attendance`.
 *
 * Cada paso pregunta antes de hacer porque en MySQL el DDL **no es
 * transaccional**: una migración que muere a la mitad deja su DDL aplicado y a
 * sí misma sin registrar, y el reintento choca contra "Duplicate column name"
 * sin forma de avanzar ni de volver atrás. Pasó el 01/11/2026 con la migración
 * de atribución y la única salida fue tocar la base a mano.
 */

/** Las columnas nuevas, para poder agregar solo las que falten. */
const NUEVAS = [
  /*
   * 'alta' | 'media' | 'baja'. Texto y no un enum de MySQL porque esto crece
   * —"reprogramada en el acto", "vino con el decisor", "sin presupuesto" son
   * desenlaces que el equipo distingue al hablar— y un enum obliga a un
   * `ALTER TABLE` sobre una tabla en uso para agregar un valor. El conjunto
   * válido lo fija `meetingQuality.js`, que es donde se puede probar.
   */
  ['meeting_quality', (table) => table.string('meeting_quality', 16).nullable()],
  ['meeting_quality_at', (table) => table.timestamp('meeting_quality_at').nullable()],
  ['meeting_quality_by', (table) => table.integer('meeting_quality_by').unsigned().nullable()
    .references('id').inTable('users').onDelete('SET NULL')]
];

/*
 * Se repite en cada migración en vez de vivir en un módulo compartido, y es a
 * propósito: una migración es una foto de un momento del esquema, así que lo
 * que importa de afuera tiene que poder cambiar sin cambiarla. Un ayudante
 * compartido que alguien corrija el año que viene reescribiría lo que hizo esta.
 */
async function hasIndex(knex, tabla, indice) {
  const [rows] = await knex.raw(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [tabla, indice]
  );
  return rows.length > 0;
}

export async function up(knex) {
  for (const [nombre, definir] of NUEVAS) {
    if (await knex.schema.hasColumn('scheduled_meetings', nombre)) continue;
    await knex.schema.alterTable('scheduled_meetings', definir);
  }

  // De esta columna cuelgan los conteos por anuncio y por campaña del reporte
  // de Campañas, que filtran por ella sobre rangos de fechas.
  if (!(await hasIndex(knex, 'scheduled_meetings', 'scheduled_meetings_meeting_quality_index'))) {
    await knex.schema.alterTable('scheduled_meetings', (table) => table.index('meeting_quality'));
  }
}

export async function down(knex) {
  if (await hasIndex(knex, 'scheduled_meetings', 'scheduled_meetings_meeting_quality_index')) {
    await knex.schema.alterTable('scheduled_meetings', (table) => table.dropIndex('meeting_quality'));
  }

  for (const [nombre] of [...NUEVAS].reverse()) {
    if (!(await knex.schema.hasColumn('scheduled_meetings', nombre))) continue;
    await knex.schema.alterTable('scheduled_meetings', (table) => {
      // La clave foránea se suelta antes de la columna: MySQL no deja dropear
      // una columna que todavía sostiene una restricción.
      if (nombre === 'meeting_quality_by') table.dropForeign(nombre);
      table.dropColumn(nombre);
    });
  }
}
