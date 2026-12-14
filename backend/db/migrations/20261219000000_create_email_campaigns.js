/**
 * El módulo de email marketing: la campaña, sus destinatarios y las bajas.
 *
 * **No hay tabla de suscriptores**, y es la decisión que ordena todo lo demás:
 * "los correos registrados" son `leads.email` y `client_accounts.email`, que es
 * donde ya están. Una lista paralela habría que mantenerla sincronizada con las
 * fichas, y el día que se separen nadie sabría cuál dice la verdad — la misma
 * razón por la que Cobranzas no tiene tabla de cuotas y el Reporte de Leads no
 * tiene tabla de movimientos.
 *
 * Lo que sí es propio son las tres cosas que no existen en ningún lado: qué se
 * escribió, a quién le salió y cómo le fue a cada uno.
 */

export async function up(knex) {
  // En MySQL el DDL no es transaccional: toda migración tiene que poder
  // reintentarse después de haber muerto a la mitad.
  if (!(await knex.schema.hasTable('email_campaigns'))) {
    await knex.schema.createTable('email_campaigns', (table) => {
      table.increments('id').primary();

      /*
       * El nombre es interno (con qué se la encuentra en la lista) y el asunto
       * es lo que le llega a la gente. Son dos y no uno porque se usan para
       * cosas distintas: "Promo diciembre — v2" ordena el trabajo de adentro y
       * no es lo que se quiere leer en la bandeja de un cliente.
       */
      table.string('name', 160).notNullable();
      table.string('subject', 255).notNullable();
      /*
       * El preheader es el texto que la bandeja muestra al lado del asunto.
       * Opcional, pero cuando falta ahí aparece el principio del cuerpo, que
       * en un correo con encabezado de marca es el nombre de la empresa otra
       * vez: dos veces lo mismo y ninguna pista de qué dice adentro.
       */
      table.string('preheader', 255).nullable();
      // El título grande de la plantilla «Anuncio». La «Carta» no lo dibuja.
      table.string('heading', 255).nullable();
      // El cuerpo se guarda como TEXTO y no como HTML: ver `emailTemplate.js`.
      table.text('body', 'mediumtext').notNullable();

      /*
       * Cuál de los dos diseños. Es `varchar` y no un `enum` de MySQL porque
       * esto crece, y agregarle un valor a un enum es un `ALTER TABLE` sobre
       * una tabla en uso (misma razón que `projects.project_type`). El valor
       * por defecto corresponde: toda campaña tiene un diseño desde que
       * existe, y la que se cree por un camino que se olvide de escribirlo
       * tiene que dibujarse igual.
       */
      table.string('template', 40).notNullable().defaultTo('anuncio');

      // El botón. Admite una URL de afuera —un correo de marketing lleva al
      // sitio o a un WhatsApp—, validada en `normalizeActionUrl()`.
      table.string('action_url', 500).nullable();
      table.string('action_label', 80).nullable();

      /*
       * `borrador` → `enviando` → `enviado`. Es lo que impide mandar dos veces
       * la misma campaña: un envío repetido no es un error que se arregle
       * después, son doscientas personas recibiendo lo mismo otra vez. Texto y
       * no enum, por lo mismo que `template`.
       */
      table.string('status', 20).notNullable().defaultTo('borrador');
      table.timestamp('sent_at').nullable();

      /*
       * Quién la escribió y quién apretó enviar. Salen de la sesión y nunca de
       * un campo del formulario, igual que el autor de un aviso al equipo: son
       * lo único que contesta de dónde salió un correo que le llegó a toda la
       * base con el nombre de la empresa arriba.
       */
      table.integer('created_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');
      table.integer('sent_by').unsigned().nullable()
        .references('id').inTable('users').onDelete('SET NULL');

      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.timestamp('updated_at').defaultTo(knex.fn.now());

      // Los dos índices van declarados con la tabla y no en un `alterTable`
      // posterior: son de una tabla que esta misma migración crea, así que el
      // `hasTable()` de arriba ya los cubre. Agregarlos después obligaría
      // además a consultar `information_schema` para saber si ya están, que es
      // lo que hay que hacer cuando se le suma un índice a una tabla que ya
      // existe — y acá no existe hasta tres líneas más arriba.
      table.index('status');
      table.index('created_at');
    });
  }

  if (!(await knex.schema.hasTable('email_campaign_recipients'))) {
    await knex.schema.createTable('email_campaign_recipients', (table) => {
      table.increments('id').primary();

      table.integer('campaign_id').unsigned().notNullable()
        .references('id').inTable('email_campaigns').onDelete('CASCADE');

      /*
       * El correo y el nombre se **copian** a la fila, al revés que el
       * responsable de una tarea, que sale del join. Acá la copia es el dato:
       * lo que importa después es a qué dirección se mandó ESE correo, y eso
       * no puede cambiar porque alguien corrija la ficha o la borre. Es la
       * misma razón por la que la comisión guarda su porcentaje y el aviso
       * manual guarda su destinatario.
       */
      table.string('email', 255).notNullable();
      table.string('name', 255).nullable();

      /*
       * De qué lista salió (`lead` | `cliente`), y el id de esa ficha para
       * poder volver a ella. Es `SET NULL` y no `CASCADE` en las dos: borrar
       * una ficha no puede borrar el registro de que se le mandó un correo —
       * eso ya pasó, y es lo único que explica por qué alguien recibió algo.
       */
      table.string('source', 20).notNullable();
      table.integer('lead_id').unsigned().nullable()
        .references('id').inTable('leads').onDelete('SET NULL');

      /*
       * `pendiente` → `enviado` | `fallido`. Una fila por destinatario y no
       * una lista en la campaña, porque cada uno tiene su propio desenlace: una
       * tanda de trescientos con cuatro rebotes tiene que poder decir CUÁLES
       * cuatro, que es lo único con lo que se corrige la ficha.
       */
      table.string('status', 20).notNullable().defaultTo('pendiente');
      // El error del servidor de correo, tal cual y sin traducir: es lo único
      // que dice qué corregir (misma regla que el mensaje de rechazo de Meta).
      table.string('error', 500).nullable();
      table.timestamp('sent_at').nullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());

      /*
       * Un correo una sola vez por campaña. El desduplicado ya corre al armar
       * la lista (`dedupeRecipients()`), pero el único es lo que lo sostiene
       * cuando alguien agrega destinatarios a una campaña que ya los tenía: sin
       * él, la segunda tanda le vuelve a escribir a quien ya recibió.
       */
      table.unique(['campaign_id', 'email']);
      table.index(['campaign_id', 'status']);
    });
  }

  /*
   * Las bajas. Es tabla propia y por CORREO, no una columna en `leads`:
   *
   * (1) La misma persona tiene varias fichas —gemelas de antes del control de
   *     duplicados, y la cuenta del portal además de su lead—, así que una baja
   *     colgada de una ficha deja a las otras mandándole igual, que es
   *     exactamente lo que la persona pidió que no pasara.
   * (2) Hay correos que no son de ninguna ficha (alguien reenvía el correo y el
   *     que lo recibe se da de baja), y una columna no tiene dónde guardarlos.
   * (3) La baja tiene que **sobrevivir** a que la ficha se borre: borrada la
   *     ficha y vuelta a cargar, la columna volvería en blanco y la persona
   *     recibiría de nuevo.
   */
  if (!(await knex.schema.hasTable('email_optouts'))) {
    await knex.schema.createTable('email_optouts', (table) => {
      table.increments('id').primary();
      // En minúsculas, como lo deja `normalizeEmail()`: con dos formas del
      // mismo correo, la baja no cubre a la que se usó al mandar.
      table.string('email', 255).notNullable().unique();
      // De qué campaña se dio de baja: es lo que dice qué correo molestó.
      table.integer('campaign_id').unsigned().nullable()
        .references('id').inTable('email_campaigns').onDelete('SET NULL');
      table.timestamp('created_at').defaultTo(knex.fn.now());
    });
  }
}

export async function down(knex) {
  // Simétrico con un `up()` que pudo morir a la mitad: en orden inverso, y sin
  // asumir que las tres llegaron a crearse.
  await knex.schema.dropTableIfExists('email_optouts');
  await knex.schema.dropTableIfExists('email_campaign_recipients');
  await knex.schema.dropTableIfExists('email_campaigns');
}
