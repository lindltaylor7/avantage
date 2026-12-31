/// Una marca de asistencia tal como la guardó el servidor.
class AttendanceMark {
  const AttendanceMark({
    required this.id,
    required this.kind,
    required this.markedAt,
    required this.latitude,
    required this.longitude,
    this.accuracy,
  });

  final int id;
  final String kind;
  final DateTime markedAt;
  final double latitude;
  final double longitude;
  final int? accuracy;

  bool get isEntry => kind == 'entrada';
  String get label => isEntry ? 'Entrada' : 'Salida';

  factory AttendanceMark.fromJson(Map<String, dynamic> json) => AttendanceMark(
    id: int.parse(json['id'].toString()),
    kind: json['kind'].toString(),
    markedAt: DateTime.parse(json['marked_at'].toString()).toUtc(),
    latitude: double.parse(json['latitude'].toString()),
    longitude: double.parse(json['longitude'].toString()),
    accuracy: int.tryParse(json['accuracy_m']?.toString() ?? ''),
  );

  /// "31/12/2026 · 08:03:09", siempre en hora de Lima (UTC-5 todo el año) y no
  /// en la zona que tenga puesta el teléfono: es la misma que ve el panel.
  String get limaTime {
    final t = markedAt.toUtc().subtract(const Duration(hours: 5));
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(t.day)}/${two(t.month)}/${t.year} · ${two(t.hour)}:${two(t.minute)}:${two(t.second)}';
  }
}
