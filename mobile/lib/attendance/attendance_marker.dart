import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:local_auth/error_codes.dart' as auth_error;
import 'package:local_auth/local_auth.dart';
import 'package:local_auth_android/local_auth_android.dart';

import '../data/repositories.dart';
import '../models/attendance_mark.dart';
import '../push/device_identity.dart';

/// Algo que impide marcar y que la persona puede resolver.
class AttendanceException implements Exception {
  const AttendanceException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Verifica a la persona, toma la ubicación y manda la marca, en ese orden.
///
/// El rostro o la huella los comprueba el sistema operativo contra lo que hay
/// registrado en el teléfono: la app solo recibe un sí o un no.
class AttendanceMarker {
  AttendanceMarker(this._repository);
  final AttendanceRepository _repository;
  final LocalAuthentication _auth = LocalAuthentication();

  /// Se reusa mientras no se sepa si la marca anterior llegó: así un reintento
  /// tras una respuesta perdida no la duplica.
  final Map<String, String> _pendingRefs = {};

  /// Llamar cuando la lista del servidor ya se cargó y dice qué llegó de verdad.
  void forgetPending() => _pendingRefs.clear();

  Future<AttendanceMark> mark(String kind, {required void Function(String step) onStep}) async {
    onStep('Revisando permisos…');
    await _ensureLocation();

    onStep('Confirma que eres tú…');
    await _verifyPerson(kind);

    onStep('Obteniendo tu ubicación…');
    final position = await _position();

    onStep('Registrando…');
    final device = await DeviceIdentity.resolve();
    final result = await _repository.mark(
      kind: kind,
      latitude: position.latitude,
      longitude: position.longitude,
      accuracy: position.accuracy,
      mocked: position.isMocked,
      deviceId: device.pollingId,
      deviceLabel: device.label,
      clientRef: _pendingRefs.putIfAbsent(kind, _newRef),
    );
    _pendingRefs.remove(kind);
    return result;
  }

  Future<void> _ensureLocation() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const AttendanceException('Activa la ubicación (GPS) del teléfono e intenta de nuevo.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.deniedForever) {
      throw const AttendanceException(
        'La app no tiene permiso de ubicación. Actívalo en Ajustes → Apps → Avisos Avantage → Permisos.',
      );
    }
    if (permission == LocationPermission.denied) {
      throw const AttendanceException('Para marcar hace falta permitir el acceso a la ubicación.');
    }
  }

  Future<void> _verifyPerson(String kind) async {
    final bool ok;
    try {
      ok = await _auth.authenticate(
        localizedReason: 'Usa tu rostro o tu huella para marcar tu $kind.',
        authMessages: const [
          AndroidAuthMessages(
            signInTitle: 'Marcar asistencia',
            biometricHint: 'Verifica tu identidad',
            biometricNotRecognized: 'No se reconoció. Intenta de nuevo.',
            biometricSuccess: 'Verificado',
            cancelButton: 'Cancelar',
          ),
        ],
        // Sin `biometricOnly` el sistema ofrece el PIN, que se puede prestar.
        options: const AuthenticationOptions(biometricOnly: true, stickyAuth: true),
      );
    } on PlatformException catch (error) {
      throw AttendanceException(switch (error.code) {
        auth_error.notEnrolled || auth_error.passcodeNotSet =>
          'Este teléfono no tiene rostro ni huella registrados. Agrégalos en Ajustes → Seguridad.',
        auth_error.notAvailable =>
          'El teléfono no permite usar su rostro o huella en otras apps. Registra una huella en Ajustes → Seguridad.',
        auth_error.lockedOut => 'Demasiados intentos. Espera 30 segundos y vuelve a probar.',
        auth_error.permanentlyLockedOut =>
          'La biometría quedó bloqueada. Bloquea el teléfono, desbloquéalo con tu PIN y vuelve a probar.',
        _ => 'No se pudo verificar tu identidad (${error.message ?? error.code}).',
      });
    }
    if (!ok) throw const AttendanceException('No se verificó tu identidad. No se registró nada.');
  }

  /// Siempre una lectura nueva: la última conocida puede ser de otro lugar.
  Future<Position> _position() async {
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 25),
        ),
      );
    } on TimeoutException {
      throw const AttendanceException('No se obtuvo la ubicación. Acércate a una ventana e intenta de nuevo.');
    } on LocationServiceDisabledException {
      throw const AttendanceException('Activa la ubicación (GPS) del teléfono e intenta de nuevo.');
    }
  }

  static String _newRef() {
    final random = Random.secure();
    return List.generate(16, (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }
}
