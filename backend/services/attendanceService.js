import { db } from '../db/connection.js';
import { nextKind } from './attendance.js';
import { limaToday } from './financeDateRange.js';
import { limaDayStart } from './scheduledMeetingService.js';

const REPORT_LIMIT = 1000;

/** MySQL devuelve los DECIMAL como texto y los booleanos como 0/1. */
function present(row) {
  return {
    ...row,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    is_mocked: Boolean(row.is_mocked)
  };
}

const PUBLIC_COLUMNS = ['id', 'kind', 'marked_at', 'latitude', 'longitude', 'accuracy_m', 'is_mocked', 'device_label'];

export class AttendanceService {
  /** Guarda la marca con la hora del servidor. Repetir `client_ref` devuelve la misma fila. */
  async record(user, mark) {
    const key = { user_id: user.id, client_ref: mark.client_ref };
    try {
      await db('attendance_marks').insert({ ...mark, ...key, user_name: user.name, marked_at: new Date() });
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
    }
    return present(await db('attendance_marks').select(PUBLIC_COLUMNS).where(key).first());
  }

  /** Las últimas marcas de una persona y qué le toca marcar ahora. */
  async mine(userId) {
    const marks = (await db('attendance_marks')
      .select(PUBLIC_COLUMNS)
      .where({ user_id: userId })
      .orderBy([{ column: 'marked_at', order: 'desc' }, { column: 'id', order: 'desc' }])
      .limit(20)).map(present);
    const startOfDay = limaDayStart(limaToday());
    return { marks, next: nextKind(marks.filter((m) => new Date(m.marked_at) >= startOfDay)) };
  }

  /**
   * Las marcas del equipo entre dos días de Lima, ambos incluidos.
   *
   * `shared_device_with` nombra a quién más marcó con ese mismo teléfono: la
   * huella la comprueba el aparato, así que es la señal de que alguien pudo
   * marcar por otro.
   */
  async report({ from, to, userId = null }) {
    const rows = await db('attendance_marks')
      .select(...PUBLIC_COLUMNS, 'user_id', 'user_name', 'device_id')
      .where('marked_at', '>=', limaDayStart(from))
      .where('marked_at', '<', limaDayStart(to, 1))
      .modify((query) => { if (userId) query.where({ user_id: userId }); })
      .orderBy([{ column: 'marked_at', order: 'desc' }, { column: 'id', order: 'desc' }])
      .limit(REPORT_LIMIT + 1);

    const truncated = rows.length > REPORT_LIMIT;
    const visible = rows.slice(0, REPORT_LIMIT);
    const owners = await db('attendance_marks')
      .distinct('device_id', 'user_name')
      .whereIn('device_id', [...new Set(visible.map((row) => row.device_id))]);

    return {
      truncated,
      marks: visible.map(({ device_id: deviceId, ...row }) => ({
        ...present(row),
        shared_device_with: owners
          .filter((o) => o.device_id === deviceId && o.user_name !== row.user_name)
          .map((o) => o.user_name)
      }))
    };
  }

  /** Todas las cuentas, para el filtro: también quien nunca marcó. */
  async people() {
    return db('users').select('id', 'name').orderBy('name');
  }
}
