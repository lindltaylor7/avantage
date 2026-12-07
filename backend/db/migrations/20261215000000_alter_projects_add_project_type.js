/**
 * Agrega `projects.project_type` y deja de exigir el nivel académico y la
 * carrera: un proyecto puede ser `academico` o `empresarial`.
 *
 * El módulo nació alrededor de un solo negocio —la asesoría de tesis— y eso
 * quedó escrito en el esquema: `academic_level` y `field_of_study` son
 * `notNullable`. Un proyecto contratado por una empresa solo se podía registrar
 * inventándole un nivel académico y una carrera, así que el dato más importante
 * del proyecto (de qué negocio es) no quedaba en ninguna columna y la tabla
 * afirmaba que el cliente estudia algo que nadie le preguntó.
 *
 * **Nace sellado como `academico` y eso es leer el dato, no inventarlo.** Es la
 * diferencia con `leads.loss_reason` o `leads.qualified`, que nacen vacías
 * porque ahí el vacío significa «nadie lo registró» y un valor por defecto
 * mentiría. Acá no hay nada que registrar: todo proyecto es de un tipo desde
 * que existe, y los que ya están en la base son todos académicos —lo dicen sus
 * propias columnas obligatorias de nivel y carrera, que hasta hoy no admitían
 * NULL—. Un tercer estado «sin tipo» solo serviría para que la tabla no supiera
 * qué mostrar. El `defaultTo` hace el backfill y es además la red para el
 * camino de alta que se agregue mañana y se olvide de escribir la columna.
 *
 * El catálogo de tipos vive en `backend/services/projectType.js` (con su espejo
 * `src/projectType.js`, que el test compara) y no en una tabla: de esta palabra
 * cuelgan qué campos se piden y qué valida la ruta, así que no es un rótulo que
 * cada quien pueda ampliar sobre la marcha. Por lo mismo la columna es
 * `varchar` y no un `enum` de MySQL: agregarle un valor a un enum es un
 * `ALTER TABLE` sobre una tabla en uso.
 *
 * Reintentable, como pide la regla de las migraciones de este repo: en MySQL el
 * DDL no es transaccional, así que se pregunta por cada columna antes de
 * tocarla y los `alter()` de nulabilidad son idempotentes por naturaleza.
 */
export async function up(knex) {
  if (!(await knex.schema.hasTable('projects'))) return;

  if (!(await knex.schema.hasColumn('projects', 'project_type'))) {
    await knex.schema.alterTable('projects', (table) => {
      table.string('project_type', 30).notNullable().defaultTo('academico');
    });
  }

  /*
   * El nivel y la carrera pasan a admitir NULL. Es la mitad del cambio sin la
   * cual la otra no sirve: un proyecto empresarial no tiene ninguno de los dos,
   * y con las columnas obligatorias habría que guardarles un texto cualquiera
   * —«No aplica»— que después hay que recordar no mostrar en seis pantallas.
   */
  if (await knex.schema.hasColumn('projects', 'academic_level')) {
    await knex.schema.alterTable('projects', (table) => {
      table.string('academic_level', 120).nullable().alter();
    });
  }

  if (await knex.schema.hasColumn('projects', 'field_of_study')) {
    await knex.schema.alterTable('projects', (table) => {
      table.string('field_of_study', 150).nullable().alter();
    });
  }
}

/*
 * Simétrico con el `up()`: la columna se quita solo si está.
 *
 * Lo que NO se hace es devolverle el `notNullable` al nivel y a la carrera, y
 * es a propósito: un proyecto empresarial creado mientras la columna existía
 * los tiene en NULL, así que ese `ALTER TABLE` fallaría contra exactamente las
 * filas que esta migración hizo posibles — y rellenarlos con un texto inventado
 * para poder volver atrás es peor que dejar dos columnas que admiten nulos.
 */
export async function down(knex) {
  if (!(await knex.schema.hasTable('projects'))) return;

  if (await knex.schema.hasColumn('projects', 'project_type')) {
    await knex.schema.alterTable('projects', (table) => {
      table.dropColumn('project_type');
    });
  }
}
