import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  PROJECT_STATUSES,
  projectStatusClass,
  projectStatusHint,
  projectStatusKey,
  projectStatusOrder
} from '../../../src/projectStatus.js';

/**
 * El catálogo de estados de un proyecto.
 *
 * Lo que esto cierra: la lista de estados, el mapa a clases CSS y la paleta
 * entera estaban escritos DOS veces —en `ProjectsView.vue` y en
 * `ProjectDetailView.vue`—, y encima la paleta de la ficha estaba partida a la
 * mitad, con dos colores arriba del archivo y los otros cuatro doscientas
 * líneas más abajo. Corregir un color en la tabla dejaba la ficha del mismo
 * proyecto mostrando otro, y agregar un estado obligaba a tocar cuatro sitios
 * sin que nada fallara si se olvidaba uno.
 */

const LEER = (relativo) => fs.readFileSync(path.join(process.cwd(), relativo), 'utf8');

/*
 * Las pantallas del módulo de Proyectos. `ProjectsLayout` es la columna con la
 * lista —antes era `ProjectsView`, la tabla a pantalla completa— y
 * `ProjectDetailView` es la ficha. Las dos dibujan la píldora de estado, y son
 * las dos que la tenían copiada.
 */
const PROJECT_VIEWS = ['src/views/ProjectsLayout.vue', 'src/views/ProjectDetailView.vue'];

test('los seis estados van en el orden del camino del proyecto, no en el alfabético', () => {
  /*
   * De este orden depende el orden de los grupos del tablero: "Cancelado"
   * antes que "Creado" no significa nada, y un tablero que empieza por los
   * proyectos muertos pone arriba lo que menos se mira.
   */
  assert.deepEqual(PROJECT_STATUSES, [
    'Creado', 'Activo', 'Iniciado', 'En Desarrollo', 'Entregado', 'Cancelado'
  ]);
  assert.ok(projectStatusOrder('Creado') < projectStatusOrder('Entregado'));
  assert.ok(projectStatusOrder('Entregado') < projectStatusOrder('Cancelado'));
});

test('un estado que no es del catálogo ordena al final y no al principio', () => {
  /*
   * Un estado que no se reconoce es un dato raro. Puesto arriba se llevaría el
   * primer lugar de la pantalla justo lo que menos se entiende; y devuelve un
   * número y no `null` para que el `sort` no dependa de cómo trate su
   * comparador a los huecos.
   */
  const raro = projectStatusOrder('Pausado');
  assert.equal(typeof raro, 'number');
  assert.ok(raro >= PROJECT_STATUSES.length);
  assert.ok(raro > projectStatusOrder('Cancelado'));
});

test('cada estado tiene su clase, y la de "En Desarrollo" no lleva espacios', () => {
  // La clave se escribe y no se deriva del nombre: un espacio o un acento mal
  // normalizado produce una clase que no existe, y una píldora sin color no
  // falla — solo se ve gris, que es el fallo que nadie reporta.
  for (const status of PROJECT_STATUSES) {
    assert.match(projectStatusKey(status), /^[a-z-]+$/, status);
  }
  assert.equal(projectStatusClass('En Desarrollo'), 'status-en-desarrollo');
  assert.equal(projectStatusClass('Creado'), 'status-creado');
});

test('lo que no es del catálogo cae en «Creado» y no en una clase inexistente', () => {
  assert.equal(projectStatusClass('Pausado'), 'status-creado');
  assert.equal(projectStatusClass(null), 'status-creado');
  assert.equal(projectStatusClass(undefined), 'status-creado');
});

test('los seis estados dicen qué significan, y lo desconocido no se inventa', () => {
  /*
   * El criterio va escrito y a la vista por la misma razón que el de
   * calificación de un lead: seis estados que cada quien interpreta a su manera
   * son seis estados que no se pueden contar — «Creado» y «Activo» son justo
   * los dos que se usan al revés si nadie los define.
   */
  for (const status of PROJECT_STATUSES) {
    assert.ok(projectStatusHint(status).length > 10, status);
  }
  assert.equal(projectStatusHint('Pausado'), '');
});

// ───────────── La paleta vive en UN sitio y no vuelve a las vistas ──────────

test('los seis colores están definidos una sola vez, en style.css', () => {
  /*
   * El sitio donde viven es `src/style.css`, junto al sistema de píldoras del
   * panel, porque los comparten el tablero de Proyectos y la ficha. El test
   * mira el ARCHIVO y no el resultado: una copia en el `<style scoped>` de una
   * vista no rompe nada — simplemente le gana a la compartida en esa pantalla
   * y las dos empiezan a decir cosas distintas, que es el fallo que esto cierra.
   */
  const css = LEER('src/style.css');
  for (const status of PROJECT_STATUSES) {
    const clase = projectStatusClass(status);
    const definiciones = css.split('\n').filter((l) => l.trimStart().startsWith(`.${clase} `));
    assert.equal(definiciones.length, 1, `${clase} está definida ${definiciones.length} veces en style.css`);
  }
});

test('ninguna vista de Proyectos vuelve a definir los colores de estado', () => {
  for (const vista of PROJECT_VIEWS) {
    const source = LEER(vista);
    const estilos = source.slice(source.indexOf('<style'));
    for (const status of PROJECT_STATUSES) {
      const clase = projectStatusClass(status);
      assert.equal(
        estilos.includes(`.${clase} {`),
        false,
        `${vista} volvió a definir .${clase}: la paleta tiene que seguir saliendo de style.css`
      );
    }
  }
});

test('ninguna vista de Proyectos vuelve a escribir la lista de estados a mano', () => {
  /*
   * La otra mitad: con el mapa de estado → clase copiado en una vista, agregar
   * un estado al catálogo lo deja sin color en esa pantalla y en ninguna otra,
   * que es exactamente como estaba antes.
   */
  for (const vista of PROJECT_VIEWS) {
    const source = LEER(vista);
    assert.equal(
      /'En Desarrollo':\s*'status-en-desarrollo'/.test(source),
      false,
      `${vista} volvió a escribir el mapa de estados: tiene que importarlo de projectStatus.js`
    );
  }
});
