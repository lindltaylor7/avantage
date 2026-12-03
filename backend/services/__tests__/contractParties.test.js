import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allClientParties,
  cleanParties,
  joinEs,
  joinField,
  partiesSentence
} from '../contractParties.js';
import { buildContractDocument, contractPlaceholders } from '../contractDocument.js';

/**
 * Las personas que firman el contrato del lado del cliente. De estas reglas
 * depende lo que dice un papel que alguien firma, así que se prueban sin base
 * de datos y contra el documento de verdad.
 */

const BASE = {
  id: 7,
  title: 'CONTRATO DE LOCACIÓN DE SERVICIOS',
  status: 'borrador',
  created_at: new Date('2026-12-03T10:00:00Z'),
  client_name: 'Dany Pérez',
  client_dni: '12345678',
  client_address: 'Jr. Uno 123',
  clauses: [],
  deliverables: []
};

test('una parte sin nombre no se guarda', () => {
  /*
   * Un DNI o un domicilio sueltos no identifican a nadie y no se pueden poner
   * sobre una línea de firma. Es la misma regla por la que una entrega sin
   * descripción no entra en el cronograma.
   */
  const limpias = cleanParties([
    { name: '  Juan Soto  ', dni: ' 87654321 ' },
    { name: '', dni: '11111111', address: 'Av. Dos' },
    { name: 'Ana Ríos' }
  ]);
  assert.equal(limpias.length, 2);
  assert.deepEqual(limpias.map((p) => p.name), ['Juan Soto', 'Ana Ríos']);
  // El orden de la lista es el orden en que se imprimen las firmas.
  assert.deepEqual(limpias.map((p) => p.position), [1, 2]);
  // Lo vacío queda en null y no en cadena vacía: la columna admite nulos y el
  // documento sabe imprimir una línea para llenar a mano.
  assert.equal(limpias[1].dni, null);
});

test('el cliente principal va primero y sale de las columnas del contrato', () => {
  // La asimetría (el primero en `contracts.client_*`, los demás en su tabla)
  // se resuelve acá y una sola vez.
  const partes = allClientParties({ ...BASE, parties: [{ name: 'Juan Soto', dni: '87654321' }] });
  assert.equal(partes.length, 2);
  assert.equal(partes[0].name, 'Dany Pérez');
  assert.equal(partes[1].name, 'Juan Soto');

  // Sin partes adicionales sigue habiendo una: la del contrato.
  assert.equal(allClientParties(BASE).length, 1);
});

test('la unión en castellano descarta los huecos', () => {
  assert.equal(joinEs(['A']), 'A');
  assert.equal(joinEs(['A', 'B']), 'A y B');
  assert.equal(joinEs(['A', 'B', 'C']), 'A, B y C');
  // Con dos firmantes y un solo DNI cargado, "12345678 y " es peor que
  // "12345678": el documento ya tiene su forma de decir que un dato falta.
  assert.equal(joinEs(['12345678', null, '  ']), '12345678');
  assert.equal(joinEs([]), null);
  assert.equal(joinEs(), null);
});

test('con un solo firmante los marcadores dicen exactamente lo de antes', () => {
  /*
   * Es la propiedad que permite agregar esto sin tocar ningún contrato ya
   * emitido: `contract_parties` nace vacía, así que todos los documentos
   * existentes imprimen lo mismo que imprimían.
   */
  const values = contractPlaceholders(BASE);
  assert.equal(values.cliente, 'Dany Pérez');
  assert.equal(values.dni, '12345678');
  assert.equal(values.domicilio, 'Jr. Uno 123');
});

test('con varios firmantes los marcadores los nombran a todos', () => {
  const contract = { ...BASE, parties: [{ name: 'Juan Soto', dni: '87654321', address: 'Av. Dos 456' }] };
  const values = contractPlaceholders(contract);
  assert.equal(values.cliente, 'Dany Pérez y Juan Soto');
  assert.equal(values.dni, '12345678 y 87654321');
  assert.equal(joinField(contract, 'address'), 'Jr. Uno 123 y Av. Dos 456');
});

test('{{clientes}} escribe la comparecencia persona por persona', () => {
  const frase = partiesSentence({
    ...BASE,
    parties: [{ name: 'Juan Soto', dni: '87654321', address: 'Av. Dos 456' }, { name: 'Ana Ríos' }]
  });
  // Punto y coma entre personas porque dentro de cada una ya hay comas.
  assert.equal(
    frase,
    'Dany Pérez, identificado(a) con DNI 12345678, con domicilio en Jr. Uno 123; '
    + 'Juan Soto, identificado(a) con DNI 87654321, con domicilio en Av. Dos 456; y Ana Ríos'
  );
  // De cada persona se dice SOLO lo que se sabe: sin DNI no se afirma un dato
  // en blanco, se omite el inciso.
  assert.ok(!frase.includes('Ana Ríos, identificado'));
});

test('cada firmante tiene su línea de firma en el documento', () => {
  const uno = buildContractDocument(BASE);
  const firmasUno = [...uno.matchAll(/<b>(EL CLIENTE[^<]*)<\/b>/g)].map((m) => m[1]);
  // Con uno solo, el rótulo no se numera: un "1" al lado no distingue nada.
  assert.deepEqual(firmasUno, ['EL CLIENTE']);
  assert.ok(!uno.includes('class="c-signatures is-many"'));

  const tres = buildContractDocument({
    ...BASE,
    parties: [{ name: 'Juan Soto', dni: '87654321' }, { name: 'Ana Ríos' }]
  });
  const firmasTres = [...tres.matchAll(/<b>(EL CLIENTE[^<]*)<\/b>/g)].map((m) => m[1]);
  assert.deepEqual(firmasTres, ['EL CLIENTE 1', 'EL CLIENTE 2', 'EL CLIENTE 3']);
  assert.ok(tres.includes('Juan Soto'));
  assert.ok(tres.includes('Ana Ríos'));
  // Con tres firmas las columnas se achican en vez de dejar una suelta abajo.
  assert.ok(tres.includes('class="c-signatures is-many"'));
});
