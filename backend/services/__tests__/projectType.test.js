import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROJECT_TYPE,
  PROJECT_TYPES,
  PROJECT_TYPE_META,
  academicFieldsFor,
  normalizeProjectType,
  projectTypeLabel,
  projectTypeOf,
  requiresAcademicFields
} from '../projectType.js';
import * as pantalla from '../../../src/projectType.js';

/**
 * De qué tipo es un proyecto: el catálogo cerrado, sus reglas, y que el espejo
 * de la pantalla diga exactamente lo mismo que el servidor.
 */

test('son los dos tipos acordados, en orden', () => {
  assert.deepEqual(PROJECT_TYPES, ['academico', 'empresarial']);
});

test('cada tipo tiene nombre, nombre corto y criterio escrito', () => {
  // El criterio va a la vista en el formulario por la misma razón que el de
  // calificación del lead: dos personas clasificando distinto vuelven el campo
  // tan inútil como no tenerlo.
  for (const key of PROJECT_TYPES) {
    const meta = PROJECT_TYPE_META[key];
    assert.ok(meta.label, `${key} sin etiqueta`);
    assert.ok(meta.short, `${key} sin nombre corto`);
    assert.ok(meta.icon, `${key} sin icono`);
    assert.ok(meta.hint, `${key} sin criterio escrito`);
  }
});

test('el tipo por defecto es uno del catálogo', () => {
  assert.ok(PROJECT_TYPES.includes(DEFAULT_PROJECT_TYPE));
  assert.equal(DEFAULT_PROJECT_TYPE, 'academico');
});

/* ──────────────────────────── Normalizar ──────────────────────────────── */

test('lo que no vino es null y lo que no es del catálogo es undefined', () => {
  /*
   * Son dos respuestas distintas y no una: `null` deja a quien llama elegir
   * entre el valor por defecto (un alta) y no tocar nada (una edición parcial),
   * mientras que `undefined` es un error que la ruta tiene que contestar con un
   * 400. Si un valor mal escrito cayera en el tipo por defecto, el proyecto
   * quedaría afirmando algo que nadie dijo.
   */
  for (const vacio of [null, undefined, '']) {
    assert.equal(normalizeProjectType(vacio), null, `${JSON.stringify(vacio)} debería ser null`);
  }
  for (const invalido of ['empresa', 'corporativo', 'tesis', 'otro', 'academic']) {
    assert.equal(normalizeProjectType(invalido), undefined, `${invalido} debería ser undefined`);
  }
});

test('acepta el tipo con espacios y en mayúsculas', () => {
  // Llega de un desplegable, pero también de la API: lo que es el mismo tipo
  // escrito distinto tiene que guardarse igual, o la tabla tendría dos tipos.
  assert.equal(normalizeProjectType(' Empresarial '), 'empresarial');
  assert.equal(normalizeProjectType('ACADEMICO'), 'academico');
});

test('leer un proyecto nunca devuelve vacío', () => {
  // Una fila escrita por un camino que no conoce la columna se lee como
  // académico, que es lo que de hecho era todo lo anterior a ella.
  assert.equal(projectTypeOf({ project_type: 'empresarial' }), 'empresarial');
  assert.equal(projectTypeOf({ project_type: null }), DEFAULT_PROJECT_TYPE);
  assert.equal(projectTypeOf({ project_type: 'cualquier cosa' }), DEFAULT_PROJECT_TYPE);
  assert.equal(projectTypeOf({}), DEFAULT_PROJECT_TYPE);
  assert.equal(projectTypeOf(undefined), DEFAULT_PROJECT_TYPE);
});

test('la etiqueta de un tipo que no existe es null y no un texto inventado', () => {
  assert.equal(projectTypeLabel('academico'), 'Académico');
  assert.equal(projectTypeLabel('empresarial'), 'Empresarial');
  assert.equal(projectTypeLabel('empresa'), null);
});

/* ───────────────── Qué campos tiene cada tipo ─────────────────────────── */

test('solo el proyecto académico tiene nivel y carrera', () => {
  assert.equal(requiresAcademicFields('academico'), true);
  assert.equal(requiresAcademicFields('empresarial'), false);
  // Sin tipo se trata como académico, igual que al leerlo: el formulario de
  // siempre sigue pidiendo lo de siempre.
  assert.equal(requiresAcademicFields(null), true);
});

test('un proyecto empresarial guarda el nivel y la carrera en NULL', () => {
  /*
   * La decisión la toma el servidor y no la pantalla escondiendo campos: lo que
   * no se filtra acá entra igual por la API, y un proyecto de una empresa con
   * "Posgrado (Maestría)" guardado hace que la tabla le atribuya al cliente una
   * carrera que nadie le preguntó.
   */
  const campos = academicFieldsFor('empresarial', {
    academicLevel: 'Posgrado (Maestría)',
    fieldOfStudy: 'Ingeniería de Sistemas'
  });
  assert.deepEqual(campos, { academic_level: null, field_of_study: null });
});

test('un proyecto académico guarda lo que vino, recortado', () => {
  assert.deepEqual(
    academicFieldsFor('academico', { academicLevel: '  Pregrado  ', fieldOfStudy: 'Derecho' }),
    { academic_level: 'Pregrado', field_of_study: 'Derecho' }
  );
  // Lo vacío es null y no una cadena vacía: la columna admite nulos y una
  // cadena vacía se lee distinto en cada pantalla que la muestre.
  assert.deepEqual(
    academicFieldsFor('academico', { academicLevel: '   ', fieldOfStudy: undefined }),
    { academic_level: null, field_of_study: null }
  );
});

/* ───────────────────── El espejo de la pantalla ───────────────────────── */

test('la pantalla ofrece exactamente los tipos que el servidor acepta', () => {
  /*
   * Sin esta comprobación, agregar un tipo de un solo lado deja el formulario
   * ofreciendo algo que la ruta rechaza con 400, o un tipo guardado que la
   * tabla no sabe nombrar. Es la misma prueba (y la misma razón) que la de los
   * motivos de pérdida y el reparto de leads contra sus espejos.
   */
  assert.deepEqual(pantalla.PROJECT_TYPES, PROJECT_TYPES);
  assert.equal(pantalla.DEFAULT_PROJECT_TYPE, DEFAULT_PROJECT_TYPE);
  for (const key of PROJECT_TYPES) {
    assert.equal(pantalla.PROJECT_TYPE_META[key].label, PROJECT_TYPE_META[key].label, `${key}: etiqueta distinta`);
    assert.equal(pantalla.PROJECT_TYPE_META[key].short, PROJECT_TYPE_META[key].short, `${key}: nombre corto distinto`);
    assert.equal(pantalla.PROJECT_TYPE_META[key].icon, PROJECT_TYPE_META[key].icon, `${key}: icono distinto`);
    assert.equal(pantalla.PROJECT_TYPE_META[key].hint, PROJECT_TYPE_META[key].hint, `${key}: criterio distinto`);
  }
});

test('las dos puntas leen el tipo guardado igual', () => {
  for (const valor of ['academico', 'empresarial', null, '', 'empresa', undefined]) {
    assert.equal(
      pantalla.projectTypeOf({ project_type: valor }),
      projectTypeOf({ project_type: valor }),
      `discrepan leyendo ${JSON.stringify(valor)}`
    );
  }
});

test('las dos puntas preguntan lo mismo por los campos académicos', () => {
  // El formulario esconde esos campos con esta pregunta y la ruta los exige con
  // ella: si se separan, queda un campo obligatorio que no se ve.
  for (const tipo of [...PROJECT_TYPES, null, 'empresa']) {
    assert.equal(
      pantalla.requiresAcademicFields(tipo),
      requiresAcademicFields(tipo),
      `discrepan para ${JSON.stringify(tipo)}`
    );
  }
});

test('la pantalla le pone un tinte a cada tipo, pero el nombre va escrito', () => {
  // El color nunca va solo: el oliva y el azul son el mismo color con
  // deuteranopía, misma regla que las píldoras de motivo de pérdida.
  for (const key of PROJECT_TYPES) {
    assert.ok(pantalla.PROJECT_TYPE_META[key].tone, `${key} sin tinte`);
    assert.ok(pantalla.PROJECT_TYPE_META[key].short, `${key} sin palabra que escribir`);
  }
});
