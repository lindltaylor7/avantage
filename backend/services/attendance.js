/**
 * Qué marca de asistencia se acepta. Puro, para poder probarlo.
 *
 * La hora no figura acá a propósito: la pone el servidor. El reloj del teléfono
 * lo cambia cualquiera desde los ajustes.
 */
export const ATTENDANCE_KINDS = ['entrada', 'salida'];

const text = (value, max) => String(value ?? '').trim().slice(0, max) || null;

/** `Number(null)` y `Number('')` son 0, y (0, 0) es un punto válido del mapa. */
function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return NaN;
  return Number(value);
}

/** `{ mark }` lista para guardar, o `{ error }` con el texto para la persona. */
export function parseMark(body) {
  const kind = String(body?.kind ?? '');
  if (!ATTENDANCE_KINDS.includes(kind)) return { error: 'Indica si es entrada o salida.' };

  const latitude = toNumber(body.latitude);
  const longitude = toNumber(body.longitude);
  if (!(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
    return { error: 'La marca llegó sin una ubicación válida. Activa el GPS e intenta de nuevo.' };
  }

  // Sin esta referencia, un reintento tras una respuesta perdida marcaría dos veces.
  const clientRef = text(body.clientRef, 64);
  const deviceId = text(body.deviceId, 64);
  if (!clientRef || !deviceId) return { error: 'Actualiza la app para registrar tu asistencia.' };

  const accuracy = toNumber(body.accuracy);
  return {
    mark: {
      kind,
      latitude,
      longitude,
      accuracy_m: accuracy >= 0 ? Math.min(Math.round(accuracy), 1_000_000) : null,
      is_mocked: body.mocked === true,
      device_id: deviceId,
      device_label: text(body.deviceLabel, 120),
      client_ref: clientRef
    }
  };
}

/** Lo que la app propone: lo contrario de la última marca de hoy. */
export function nextKind(todayMarks) {
  return todayMarks[0]?.kind === 'entrada' ? 'salida' : 'entrada';
}
