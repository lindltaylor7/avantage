import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../state/app_state.dart';
import 'attendance_page.dart';
import 'notifications_page.dart';

/// Avisos y Asistencia. La segunda solo existe en el celular: en escritorio y
/// web no hay GPS ni biometría con los que marcar.
class HomePage extends StatefulWidget {
  const HomePage({super.key, required this.state});
  final AppState state;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int _index = 0;

  static bool get _canMark =>
      !kIsWeb && (defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS);

  @override
  Widget build(BuildContext context) {
    if (!_canMark) return NotificationsPage(state: widget.state);
    return Scaffold(
      // Avisos queda siempre montada: es la que abre el enlace de un push.
      body: IndexedStack(
        index: _index,
        children: [
          NotificationsPage(state: widget.state),
          if (_index == 1) AttendancePage(state: widget.state) else const SizedBox.shrink(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (index) => setState(() => _index = index),
        destinations: [
          NavigationDestination(
            icon: Badge.count(
              count: widget.state.unread,
              isLabelVisible: widget.state.unread > 0,
              child: const Icon(Icons.notifications_outlined),
            ),
            label: 'Avisos',
          ),
          const NavigationDestination(icon: Icon(Icons.fingerprint), label: 'Asistencia'),
        ],
      ),
    );
  }
}
