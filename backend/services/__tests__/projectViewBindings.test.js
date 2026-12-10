import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Que cada función que la plantilla de una vista de Proyectos LLAMA siga
 * existiendo en su `<script setup>`.
 *
 * Esto cierra un fallo real y de los peores: `clientTitle()` se perdió al sacar
 * de `ProjectsLayout` el código que solo servía a la tabla vieja —estaba
 * escrita entre dos funciones que sí sobraban— y **la compilación siguió
 * pasando**. Vue resuelve los nombres de la plantilla en tiempo de ejecución,
 * así que `npm run build` no dice nada; lo que pasa es que al dibujar la
 * primera fila se lanza "clientTitle is not a function", el `v-for` entero
 * aborta y la columna aparece con sus cabeceras de grupo, sus cuentas
 * correctas… y ni un solo proyecto debajo. Desde afuera se ve como "no se
 * muestran los proyectos", que manda a buscar el fallo en la API.
 *
 * El test mira el ARCHIVO y no el resultado, por lo mismo que el de la paleta
 * de estados: no hace falta levantar un navegador para contestar esta pregunta,
 * y la respuesta vale para las tres pantallas del módulo.
 *
 * Está acotado a las vistas de Proyectos a propósito. La comprobación es un
 * análisis de texto, no un intérprete: sobre las cuarenta vistas del panel
 * acabaría marcando construcciones legítimas que nadie quiere "arreglar", y un
 * test con falsos positivos se termina ignorando entero. Para sumar otra
 * pantalla, se agrega a `VIEWS` y se mira qué sale.
 */

const VIEWS = [
  'src/views/ProjectsLayout.vue',
  'src/views/ProjectsEmptyView.vue',
  'src/views/ProjectDetailView.vue'
];

/**
 * Lo que NO hay que buscar en el script: lo que trae el lenguaje.
 *
 * Son dos cosas. Los **métodos** de un objeto —`project.topic.trim()` llama a
 * `trim`, que no es ni tiene que ser una función de la vista— y los
 * **globales** que Vue deja usar dentro de una plantilla (`String(x)`,
 * `Math.round(...)`): están en su lista blanca, así que no se declaran en el
 * `<script setup>` y exigirlo sería pedir que se envuelvan en una función
 * propia para contentar a un test.
 */
const DEL_LENGUAJE = new Set([
  'String', 'Number', 'Boolean', 'Array', 'Object', 'Math', 'JSON', 'Date',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'filter', 'map', 'join', 'slice', 'split', 'trim', 'includes', 'get', 'has',
  'push', 'find', 'findIndex', 'some', 'every', 'sort', 'reverse', 'concat',
  'toLowerCase', 'toUpperCase', 'toFixed', 'padStart', 'padEnd', 'replace',
  'startsWith', 'endsWith', 'indexOf', 'at', 'keys', 'values', 'entries',
  'toString', 'valueOf', 'stringify', 'parse', 'round', 'max', 'min', 'abs'
]);

const leer = (relativo) => fs.readFileSync(path.join(process.cwd(), relativo), 'utf8');

/** El trozo entre dos marcas de un SFC. */
function seccion(source, desde, hasta) {
  const i = source.indexOf(desde);
  const j = source.indexOf(hasta);
  assert.ok(i !== -1 && j !== -1 && i < j, `no se encontró ${desde} … ${hasta}`);
  return source.slice(i, j);
}

/**
 * Las funciones que la plantilla llama.
 *
 * Se miran las expresiones de Vue —directivas, atributos ligados, manejadores
 * y las interpolaciones— y de cada una se saca todo `nombre(`. Lo precedido por
 * un punto se descarta antes: es un método de un objeto, no una función de la
 * vista.
 */
function llamadasDeLaPlantilla(template) {
  const expresiones = [
    ...template.matchAll(/(?:v-if|v-else-if|v-for|v-show|v-model|:[\w.-]+|@[\w.-]+)="([^"]*)"/g),
    ...template.matchAll(/\{\{([^}]*)\}\}/g)
  ].map((m) => m[1]);

  const nombres = new Set();
  for (const expresion of expresiones) {
    // El primer grupo es lo que viene ANTES del nombre (para descartar `.algo(`);
    // el que interesa es el segundo.
    for (const [, , nombre] of expresion.matchAll(/(^|[^.\w$])([a-zA-Z_$][\w$]*)\s*\(/g)) {
      if (!DEL_LENGUAJE.has(nombre)) nombres.add(nombre);
    }
  }
  return nombres;
}

/** Lo que el `<script setup>` declara o importa, que es lo que la plantilla ve. */
function declaracionesDelScript(script) {
  const nombres = new Set(
    [...script.matchAll(/(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1])
  );
  for (const [, grupo] of script.matchAll(/import\s+\{([^}]*)\}\s+from/g)) {
    for (const bruto of grupo.split(',')) {
      const nombre = bruto.trim().split(/\s+as\s+/).pop();
      if (nombre) nombres.add(nombre);
    }
  }
  for (const [, nombre] of script.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from/g)) nombres.add(nombre);
  return nombres;
}

for (const vista of VIEWS) {
  test(`${vista}: la plantilla no llama a nada que el script no tenga`, () => {
    const source = leer(vista);
    const template = seccion(source, '<template>', '<script setup>');
    const script = seccion(source, '<script setup>', '<style');

    const declaradas = declaracionesDelScript(script);
    const faltan = [...llamadasDeLaPlantilla(template)].filter((n) => !declaradas.has(n)).sort();

    assert.deepEqual(
      faltan,
      [],
      `${vista} llama desde la plantilla a funciones que su script no define: ${faltan.join(', ')}.\n`
        + 'La compilación pasa igual (Vue resuelve los nombres al dibujar), pero la pantalla '
        + 'lanza en el primer render y lo que se ve es una lista vacía.'
    );
  });
}

test('el detector reconoce una función que falta', () => {
  /*
   * La prueba del propio test: sin esto, un extractor que no encuentra NADA
   * pasa los tres casos de arriba y no comprueba nada — el fallo silencioso de
   * siempre, con el signo cambiado.
   */
  const template = '<template><a :title="clientTitle(project)">{{ formatDate(x) }}</a></template>';
  const llamadas = llamadasDeLaPlantilla(template);
  assert.deepEqual([...llamadas].sort(), ['clientTitle', 'formatDate']);

  // Y que NO confunda un método de un objeto con una función de la vista.
  const conMetodo = '<template><p>{{ project.topic.trim() }}</p></template>';
  assert.deepEqual([...llamadasDeLaPlantilla(conMetodo)], []);
});
