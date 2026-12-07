import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROJECT_ROLE_WORDS,
  projectAssignees,
  projectAssigneesIsFallback,
  worksProjects
} from '../../../src/data/projectRoles.js';
import { worksLeads } from '../../../src/data/leadRoles.js';

/**
 * A quién se le ofrece llevar un proyecto. Es la hermana de `leadRoles.test.js`
 * y comprueba lo mismo del otro lado del negocio: un proyecto académico lo
 * lleva el equipo operativo, y uno empresarial cualquiera.
 */

const con = (role_name) => ({ role_name });

test('entran los roles que trabajan proyectos académicos', () => {
  for (const rol of ['Operativo', 'Operativa', 'Operaciones', 'Asesor Operativo']) {
    assert.equal(worksProjects(con(rol)), true, rol);
  }
});

test('no entra quien puede abrir Proyectos por tener todos los permisos', () => {
  /*
   * Es justo el problema que esto viene a arreglar: `projects.view` lo tienen
   * el administrador —por tenerlos todos— y cualquiera a quien se le haya dado
   * para mirar, así que preguntar por el permiso devuelve la lista entera.
   */
  assert.equal(worksProjects(con('Administrador')), false);
  assert.equal(worksProjects(con('Marketing')), false);
  assert.equal(worksProjects(con('Setter')), false);
  assert.equal(worksProjects(con('Closer')), false);
  assert.equal(worksProjects(con('Comercial')), false);
});

test('"Asesor" a secas no alcanza: en este panel el closer también es asesor', () => {
  // Su calendario, su disponibilidad y su Meet se llaman "del asesor". Incluir
  // la palabra devolvería al desplegable a la gente de ventas que esto saca.
  assert.equal(worksProjects(con('Asesor')), false);
  assert.equal(worksProjects(con('Asesor Comercial')), false);
});

test('los roles compuestos y los plurales entran solos', () => {
  assert.equal(worksProjects(con('Equipo Operativo')), true);
  assert.equal(worksProjects(con('Jefe de Operaciones')), true);
  assert.equal(worksProjects(con('Operativos')), true);
  assert.equal(worksProjects(con('Coordinador Operativo Senior')), true);
});

test('la raíz tiene que empezar una palabra, no estar metida en otra', () => {
  assert.equal(worksProjects(con('Cooperativa')), false);
  assert.equal(worksProjects(con('Recepción')), false);
});

test('las tildes y las mayúsculas no deciden nada', () => {
  assert.equal(worksProjects(con('OPERATIVO')), true);
  assert.equal(worksProjects(con('Operación')), true);
});

test('sin rol no se ofrece a nadie', () => {
  assert.equal(worksProjects(con(null)), false);
  assert.equal(worksProjects(con('')), false);
  assert.equal(worksProjects(null), false);
  assert.equal(worksProjects(undefined), false);
});

test('las dos preguntas son independientes: ningún rol trabaja las dos cosas', () => {
  // Si un rol pasara las dos, el mismo desplegable estaría ofreciendo al
  // vendedor para llevar la tesis y al asesor para trabajar leads.
  for (const rol of ['Operativo', 'Asesor Operativo', 'Operaciones']) {
    assert.equal(worksLeads(con(rol)), false, `${rol} no debería trabajar leads`);
  }
  for (const rol of ['Setter', 'Closer', 'Comercial', 'Jefe de Ventas']) {
    assert.equal(worksProjects(con(rol)), false, `${rol} no debería trabajar proyectos`);
  }
});

/* ───────────────── A quién se le ofrece ESTE proyecto ──────────────────── */

const directorio = [
  { id: 1, name: 'Administrador', role_name: 'Administrador' },
  { id: 2, name: 'Alessandra', role_name: 'Setter' },
  { id: 3, name: 'Brayan', role_name: 'Operativo' },
  { id: 4, name: 'Cristian', role_name: 'Asesor Operativo' },
  { id: 5, name: 'Kevin', role_name: 'Closer' }
];

test('un proyecto académico ofrece solo al equipo operativo', () => {
  assert.deepEqual(projectAssignees(directorio, 'academico').map((u) => u.id), [3, 4]);
  assert.equal(projectAssigneesIsFallback(directorio, 'academico'), false);
});

test('un proyecto empresarial ofrece a todo el panel', () => {
  // No hay especialidad académica que exigir, y recortar sería inventar una
  // regla que nadie pidió.
  assert.deepEqual(projectAssignees(directorio, 'empresarial').map((u) => u.id), [1, 2, 3, 4, 5]);
  assert.equal(projectAssigneesIsFallback(directorio, 'empresarial'), false);
});

test('sin ningún rol operativo, el académico ofrece a todos y lo dice', () => {
  /*
   * Hoy puede no existir todavía un rol "Operativo". Sin este respaldo la lista
   * quedaría vacía y no se le podría asignar líder a ningún proyecto
   * académico — y no fallaría nada: el desplegable estaría vacío y ya. Es la
   * misma salida que `assignableTeam` en `commercialTeam.js`.
   */
  const sinOperativos = directorio.filter((u) => !worksProjects(u));
  assert.deepEqual(projectAssignees(sinOperativos, 'academico').map((u) => u.id), [1, 2, 5]);
  assert.equal(projectAssigneesIsFallback(sinOperativos, 'academico'), true);
});

test('un directorio vacío no es un respaldo: no hay nada que explicar', () => {
  // "Todavía no cargó" y "ningún rol coincidió" son cosas distintas, y avisar
  // de lo segundo cuando pasa lo primero manda a crear un rol que quizá ya hay.
  assert.deepEqual(projectAssignees([], 'academico'), []);
  assert.equal(projectAssigneesIsFallback([], 'academico'), false);
});

test('un tipo desconocido se trata como empresarial y no recorta', () => {
  // La vista siempre manda un tipo normalizado (`projectTypeOf()`), pero si
  // llegara otra cosa, esconder gente es el peor de los dos errores: deja un
  // proyecto sin poder asignar sin decir por qué.
  assert.deepEqual(projectAssignees(directorio, undefined).map((u) => u.id), [1, 2, 3, 4, 5]);
});

test('la lista de raíces está escrita en un solo sitio', () => {
  assert.ok(PROJECT_ROLE_WORDS.length > 0);
  for (const raiz of PROJECT_ROLE_WORDS) {
    assert.equal(raiz, raiz.toLowerCase(), `"${raiz}" tiene mayúsculas: no coincidiría nunca`);
    assert.doesNotMatch(raiz, /[^a-z]/, `"${raiz}" tiene algo que el separador de palabras parte`);
  }
});
