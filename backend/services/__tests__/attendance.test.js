import test from 'node:test';
import assert from 'node:assert/strict';
import { nextKind, parseMark } from '../attendance.js';

const valid = {
  kind: 'entrada', latitude: -12.0464, longitude: -77.0428, accuracy: 12.6,
  mocked: false, deviceId: 'abc', deviceLabel: 'Redmi', clientRef: 'r1'
};

test('una marca completa se acepta y redondea la precisión', () => {
  const { mark, error } = parseMark(valid);
  assert.equal(error, undefined);
  assert.equal(mark.latitude, -12.0464);
  assert.equal(mark.accuracy_m, 13);
  assert.equal(mark.is_mocked, false);
});

test('sin coordenadas no se guarda como (0, 0)', () => {
  for (const latitude of [null, undefined, '', 'x', 91, NaN]) {
    assert.ok(parseMark({ ...valid, latitude }).error, String(latitude));
  }
  assert.ok(parseMark({ ...valid, longitude: -181 }).error);
});

test('rechaza un tipo desconocido, y una marca sin referencia o sin dispositivo', () => {
  assert.ok(parseMark(undefined).error);
  assert.ok(parseMark({ ...valid, kind: 'almuerzo' }).error);
  assert.ok(parseMark({ ...valid, clientRef: '' }).error);
  assert.ok(parseMark({ ...valid, deviceId: ' ' }).error);
});

test('la hora que mande el teléfono no se usa', () => {
  assert.equal('marked_at' in parseMark({ ...valid, marked_at: '2020-01-01' }).mark, false);
});

test('una ubicación simulada se guarda señalada', () => {
  assert.equal(parseMark({ ...valid, mocked: true }).mark.is_mocked, true);
});

test('propone lo contrario de la última marca del día', () => {
  assert.equal(nextKind([]), 'entrada');
  assert.equal(nextKind([{ kind: 'entrada' }]), 'salida');
  assert.equal(nextKind([{ kind: 'salida' }, { kind: 'entrada' }]), 'entrada');
});
