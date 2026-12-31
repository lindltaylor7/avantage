import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../attendance/attendance_marker.dart';
import '../data/api_client.dart';
import '../models/attendance_mark.dart';
import '../state/app_state.dart';
import 'theme.dart';

class AttendancePage extends StatefulWidget {
  const AttendancePage({super.key, required this.state});
  final AppState state;

  @override
  State<AttendancePage> createState() => _AttendancePageState();
}

class _AttendancePageState extends State<AttendancePage> {
  late final AttendanceMarker _marker = widget.state.attendanceMarker;

  List<AttendanceMark> _marks = const [];
  String _next = 'entrada';
  bool _loading = true;
  String? _step;
  String? _error;
  AttendanceMark? _justMarked;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// Devuelve el motivo si no se pudo cargar.
  Future<String?> _fetch() async {
    try {
      final (marks, next) = await widget.state.attendance.mine();
      _marker.forgetPending();
      if (mounted) {
        setState(() {
          _marks = marks;
          _next = next;
        });
      }
      return null;
    } on SessionExpiredException {
      return null;
    } catch (error) {
      return error.toString();
    }
  }

  Future<void> _load() async {
    final error = await _fetch();
    if (!mounted) return;
    setState(() {
      _loading = false;
      _error = error;
    });
  }

  Future<void> _mark(String kind) async {
    if (_step != null) return;
    setState(() {
      _error = null;
      _justMarked = null;
      _step = '';
    });
    String? failure;
    AttendanceMark? result;
    try {
      result = await _marker.mark(
        kind,
        onStep: (step) {
          if (mounted) setState(() => _step = step);
        },
      );
    } on SessionExpiredException {
      return; // `onUnauthorized` ya llevó al login.
    } catch (error) {
      failure = error.toString();
    }
    // También tras un fallo: la marca pudo llegar aunque la respuesta no.
    await _fetch();
    if (!mounted) return;
    setState(() {
      _step = null;
      _error = failure;
      _justMarked = result;
    });
  }

  Future<void> _openMap(AttendanceMark mark) => launchUrl(
    Uri.parse('https://www.google.com/maps?q=${mark.latitude},${mark.longitude}'),
    mode: LaunchMode.externalApplication,
  );

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.65);
    final other = _next == 'entrada' ? 'salida' : 'entrada';
    final busy = _step != null;

    return Scaffold(
      appBar: AppBar(title: const Text('Asistencia')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            Text(widget.state.session?.name ?? '', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            Text(
              'Verifica tu rostro o tu huella. Se registran la hora del servidor y tu ubicación de ese momento.',
              style: TextStyle(fontSize: 13.5, height: 1.4, color: muted),
            ),
            const SizedBox(height: 18),
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(76)),
              onPressed: busy || _loading ? null : () => _mark(_next),
              icon: busy
                  ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                  : const Icon(Icons.fingerprint, size: 30),
              label: Text(busy ? _step! : 'Marcar $_next', style: const TextStyle(fontSize: 18)),
            ),
            TextButton(
              onPressed: busy || _loading ? null : () => _mark(other),
              child: Text('Marcar $other en su lugar'),
            ),
            if (_error != null) _Message(icon: Icons.error_outline, color: Brand.terracotta, text: _error!),
            if (_justMarked case final mark?)
              _Message(
                icon: Icons.check_circle_outline,
                color: Brand.emerald,
                text: '${mark.label} registrada: ${mark.limaTime}',
              ),
            const SizedBox(height: 14),
            const Text('Tus últimas marcas', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            if (_loading) const Center(child: Padding(padding: EdgeInsets.all(20), child: CircularProgressIndicator())),
            if (!_loading && _marks.isEmpty)
              Text(_error == null ? 'Todavía no marcaste asistencia.' : 'No se pudieron cargar.', style: TextStyle(color: muted)),
            for (final mark in _marks)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    leading: Icon(
                      mark.isEntry ? Icons.login : Icons.logout,
                      color: mark.isEntry ? Brand.emerald : Brand.terracotta,
                    ),
                    title: Text('${mark.label} · ${mark.limaTime}', style: const TextStyle(fontSize: 14.5)),
                    subtitle: Text(
                      '${mark.latitude.toStringAsFixed(6)}, ${mark.longitude.toStringAsFixed(6)}'
                      '${mark.accuracy == null ? '' : ' (± ${mark.accuracy} m)'}',
                    ),
                    trailing: const Icon(Icons.map_outlined),
                    onTap: () => _openMap(mark),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.color, required this.text});
  final IconData icon;
  final Color color;
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(top: 6),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.10),
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: color.withValues(alpha: 0.35)),
    ),
    child: Row(
      children: [
        Icon(icon, color: color),
        const SizedBox(width: 10),
        Expanded(child: Text(text, style: const TextStyle(fontSize: 14, height: 1.35))),
      ],
    ),
  );
}
