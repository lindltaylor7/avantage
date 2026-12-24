import { db } from '../db/connection.js';
import { isAccessAdmin, isWithinSchedule, normalizeDays } from './accessSchedule.js';

// Se consulta en cada request, igual que el corte de sesiones.
const CACHE_MS = 5000;

const missingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE';

function parseDays(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

/** El horario en que cada persona puede usar el panel. Sin fila, sin límite. */
export class AccessScheduleService {
  #byUser = null;
  #readAt = 0;
  #writes = 0;

  /** Todos los horarios puestos, por usuario. */
  async all() {
    if (this.#byUser && Date.now() - this.#readAt < CACHE_MS) return this.#byUser;
    const writes = this.#writes;
    let rows = [];
    try {
      rows = await db('user_access_schedules').select('user_id', 'days');
    } catch (error) {
      // Un tropiezo de la base no levanta el bloqueo ni echa a nadie: vale lo
      // último que se supo.
      if (!missingTable(error)) {
        if (this.#byUser) return this.#byUser;
        throw error;
      }
    }
    const byUser = new Map(rows.map((r) => [Number(r.user_id), parseDays(r.days)]));
    // Si alguien guardó mientras se leía, esta foto puede ser la de antes.
    if (writes === this.#writes) {
      this.#byUser = byUser;
      this.#readAt = Date.now();
    }
    return byUser;
  }

  /** El horario que deja afuera AHORA a esta persona, o `null` si puede entrar. */
  async blockedBy({ id, permissions }) {
    if (isAccessAdmin(permissions)) return null;
    const days = (await this.all()).get(Number(id));
    return days && !isWithinSchedule(days) ? days : null;
  }

  /** Los usuarios a los que su horario deja afuera ahora. */
  async blockedUserIds() {
    return [...(await this.all())].filter(([, days]) => !isWithinSchedule(days)).map(([id]) => id);
  }

  /** `days` en `null` quita el límite. */
  async set(userId, days, { actorId }) {
    const clean = days === null ? null : normalizeDays(days);
    try {
      if (clean === null) {
        await db('user_access_schedules').where({ user_id: userId }).del();
      } else {
        await db('user_access_schedules')
          .insert({ user_id: userId, days: JSON.stringify(clean), updated_by: actorId, updated_at: new Date() })
          .onConflict('user_id').merge();
      }
    } catch (error) {
      if (!missingTable(error)) throw error;
      const pendiente = new Error('Falta aplicar la migración pendiente (npm run migrate) en el servidor.');
      pendiente.status = 503;
      throw pendiente;
    }
    this.#writes += 1;
    this.#byUser = null;
    return clean;
  }
}

/** Una sola instancia: el login, el middleware y la pantalla comparten la caché. */
export const accessScheduleService = new AccessScheduleService();
