import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ageFromBirthDate,
  ageFromText,
  graduationYearFromText,
  hasBachelor,
  leadProfileFacts
} from '../leadProfileFacts.js';

/**
 * Los tres datos que el CRM no tiene en ninguna columna y que se leen de lo que
 * la persona escribió.
 *
 * Lo que fijan estas pruebas es sobre todo lo que **no** se lee: de estas
 * columnas cuelga apagar un anuncio, así que un año inventado hace más daño que
 * un hueco — el hueco se va a buscar, el número equivocado se usa.
 */

// ───────────────────────────── Año de egreso ────────────────────────────────

test('se lee el año cuando la persona lo dice', () => {
  const opts = { year: 2026 };
  assert.equal(graduationYearFromText('Hola, egresé el 2009 de la UNCP', opts), 2009);
  assert.equal(graduationYearFromText('egresada en 2015, necesito asesoría', opts), 2015);
  assert.equal(graduationYearFromText('terminé la carrera el 2018', opts), 2018);
  assert.equal(graduationYearFromText('culminé mis estudios hace tiempo, en el 2011', opts), 2011);
  assert.equal(graduationYearFromText('me gradué el 2020', opts), 2020);
});

test('un número de cuatro cifras SIN la palabra no es un año de egreso', () => {
  /*
   * Es la regla que sostiene toda la columna. En estas conversaciones los
   * números de cuatro cifras son montos, códigos de alumno y años de
   * convocatoria: sin exigir la palabra al lado, el primero que apareciera se
   * publicaría como año de egreso.
   */
  const opts = { year: 2026 };
  assert.equal(graduationYearFromText('el monto es de 2500 soles', opts), null);
  assert.equal(graduationYearFromText('mi código de alumno es 2014203', opts), null);
  assert.equal(graduationYearFromText('la convocatoria 2024 ya cerró', opts), null);
});

test('un documento que contiene cuatro dígitos seguidos no se lee como año', () => {
  // "70200912" tiene "2009" adentro. Si se buscara con `\b` alcanzaría para
  // publicar un año de egreso a partir de un DNI.
  assert.equal(graduationYearFromText('egresé, mi DNI es 70200912', { year: 2026 }), null);
});

test('titularse no es egresar: son dos años distintos', () => {
  /*
   * "me titulé el 2018" habla del grado, no del egreso. Leerlo acá mezclaría
   * dos fechas que el equipo usa para cosas distintas; el grado va en la
   * columna de bachiller.
   */
  assert.equal(graduationYearFromText('me titulé el 2018', { year: 2026 }), null);
  assert.equal(graduationYearFromText('soy bachiller desde 2019', { year: 2026 }), null);
});

test('un año futuro es un plan y no un egreso', () => {
  // Publicarlo como pasado haría figurar como egresado a quien todavía estudia,
  // que es exactamente el lead que marketing viene a distinguir.
  assert.equal(graduationYearFromText('egreso el 2027', { year: 2026 }), null);
  assert.equal(graduationYearFromText('egreso el próximo ciclo', { year: 2026 }), null);
});

test('la palabra y el año tienen que estar cerca', () => {
  const opts = { year: 2026 };
  // Dos frases distintas no se emparejan: sin tope, un mensaje largo que
  // menciona el egreso al principio y un año cualquiera al final daría un dato.
  const lejos = 'egresé de la universidad y la verdad es que no recuerdo bien, '
    + 'pero mi hermana entró el 2012';
  assert.equal(graduationYearFromText(lejos, opts), null);
  // Cerca sí, aunque haya palabras en medio.
  assert.equal(graduationYearFromText('egresé de la universidad en el 2012', opts), 2012);
});

test('gana el PRIMER egreso mencionado, no el más reciente', () => {
  // La gente cuenta su historia en orden: el primero es el que está contando.
  assert.equal(
    graduationYearFromText('egresé el 2009 y mi esposa egresó el 2014', { year: 2026 }),
    2009
  );
});

test('sin texto no hay año', () => {
  assert.equal(graduationYearFromText(null), null);
  assert.equal(graduationYearFromText(''), null);
  assert.equal(graduationYearFromText('egresé'), null);
});

// ───────────────────────────────── Edad ─────────────────────────────────────

test('se lee la edad cuando la persona la dice', () => {
  assert.equal(ageFromText('tengo 34 años'), 34);
  assert.equal(ageFromText('28 anios'), 28);
  assert.equal(ageFromText('Soy de Huancayo, tengo 41 años'), 41);
});

test('"hace N años" no es una edad', () => {
  // Es el caso que más aparece pegado a la palabra, y justo al lado del dato
  // de egreso: "hace 3 años que egresé".
  assert.equal(ageFromText('hace 3 años que egresé'), null);
});

test('un número sin la palabra "años" no es una edad', () => {
  assert.equal(ageFromText('tengo 34'), null);
  assert.equal(ageFromText('estoy en el ciclo 8'), null);
});

test('una edad imposible no se publica', () => {
  assert.equal(ageFromText('tengo 9 años'), null);
  assert.equal(ageFromText('son 2500 años de historia'), null);
});

test('la edad de la ficha sale de la fecha de nacimiento', () => {
  assert.equal(ageFromBirthDate('2000-06-15', new Date(2026, 11, 8)), 26);
});

test('el cumpleaños cuenta el mismo día, no al día siguiente', () => {
  assert.equal(ageFromBirthDate('2000-12-08', new Date(2026, 11, 8)), 26);
  assert.equal(ageFromBirthDate('2000-12-09', new Date(2026, 11, 8)), 25);
});

test('una fecha de nacimiento que no se puede leer no produce una edad', () => {
  assert.equal(ageFromBirthDate(null), null);
  assert.equal(ageFromBirthDate('no sé'), null);
  assert.equal(ageFromBirthDate('15/06/2000'), null, 'solo el formato ISO que guarda el CRM');
  assert.equal(ageFromBirthDate('1890-01-01', new Date(2026, 11, 8)), null);
});

// ──────────────────────────────── Bachiller ─────────────────────────────────

test('el bachiller se deriva del grado de instrucción, que sí es una columna', () => {
  assert.equal(hasBachelor('Bachiller'), true);
  assert.equal(hasBachelor('Titulado'), true, 'no se puede ser titulado sin ser bachiller');
  assert.equal(hasBachelor('Magíster'), true);
  assert.equal(hasBachelor('Egresado'), false, 'egresado es justamente "le falta el grado"');
  assert.equal(hasBachelor('Estudiante'), false);
});

test('sin grado cargado NO es "no"', () => {
  /*
   * La mayoría de los leads de anuncio no tienen el grado cargado. Un "No" por
   * defecto diría que ningún lead tiene bachiller — el mismo daño con el signo
   * cambiado que hacía `qualified` cuando se derivaba de la etapa y decía "Sí"
   * en 403 de 403.
   */
  assert.equal(hasBachelor(null), null);
  assert.equal(hasBachelor(''), null);
  // Y un valor que no es del catálogo no se interpreta.
  assert.equal(hasBachelor('bachillerato trunco'), null);
});

// ──────────────────────── Los tres juntos, con su fuente ────────────────────

test('la ficha gana sobre las notas y las notas sobre los mensajes', () => {
  /*
   * El orden es por confianza: un campo lo llenó alguien a propósito y una
   * frase hay que interpretarla. Y la fuente se publica, porque un dato leído
   * de una conversación no vale lo mismo que uno cargado — la misma regla que
   * «Fuente de atribución».
   */
  const facts = leadProfileFacts({
    birthDate: '1992-01-10',
    notes: 'La clienta dice que tiene 40 años',
    ownText: 'tengo 39 años',
    today: new Date(2026, 11, 8)
  });
  assert.equal(facts.age, 34, 'nacida en 1992');
  assert.equal(facts.ageSource, 'ficha');
});

test('sin campo cargado se lee de las notas y, si no, de lo que escribió el lead', () => {
  const deNotas = leadProfileFacts({
    notes: 'egresó el 2010 según me contó',
    ownText: 'egresé el 2011',
    today: new Date(2026, 11, 8)
  });
  assert.equal(deNotas.graduationYear, 2010);
  assert.equal(deNotas.graduationYearSource, 'notas');

  const deMensajes = leadProfileFacts({
    ownText: 'egresé el 2011',
    today: new Date(2026, 11, 8)
  });
  assert.equal(deMensajes.graduationYear, 2011);
  assert.equal(deMensajes.graduationYearSource, 'mensajes');
});

test('lo que no se puede leer vuelve en null y sin fuente', () => {
  const facts = leadProfileFacts({ ownText: 'hola, quiero información' });
  assert.equal(facts.graduationYear, null);
  assert.equal(facts.graduationYearSource, null);
  assert.equal(facts.age, null);
  assert.equal(facts.ageSource, null);
  assert.equal(facts.hasBachelor, null);
});
