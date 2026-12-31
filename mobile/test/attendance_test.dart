import 'package:avantage_avisos/models/attendance_mark.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  AttendanceMark parse(String at) => AttendanceMark.fromJson({
    'id': 7,
    'kind': 'entrada',
    'marked_at': at,
    'latitude': -12.0464,
    'longitude': '-77.0428000',
    'accuracy_m': null,
  });

  test('la hora se muestra en Lima, también cuando en UTC ya es otro día', () {
    expect(parse('2027-01-01T03:04:05.000Z').limaTime, '31/12/2026 · 22:04:05');
  });

  test('lee coordenadas numéricas o en texto, y la precisión puede faltar', () {
    final mark = parse('2026-12-31T13:00:00.000Z');
    expect(mark.latitude, -12.0464);
    expect(mark.longitude, -77.0428);
    expect(mark.accuracy, isNull);
    expect(mark.label, 'Entrada');
  });
}
