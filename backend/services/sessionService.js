import { db } from '../db/connection.js';

/**
 * El corte de sesiones del panel interno.
 *
 * El JWT es stateless: firmado, vale sus 8 horas y no hay lista de sesiones que
 * vaciar. Por eso cada token lleva la **versión de sesión** vigente al firmarse
 * (`sv`), y cerrar es subir la que se exige —a todos o a una persona—: los
 * anteriores dejan de valer.
 *
 * Es un número y no la fecha del corte: `iat` va en segundos, así que
 * comparando horas un login hecho en el mismo segundo quedaría de cualquiera de
 * los dos lados. La versión es el id de la última fila de `session_revocations`,
 * que de paso deja dicho quién cerró todo y cuándo. Un token anterior a esta
 * función no trae `sv` y cuenta como 0: sigue valiendo hasta el primer corte.
 */

/**
 * Cada cuánto se vuelve a leer la versión. Se consulta en CADA request, y el
 * hosting puede correr varios procesos: el que ejecutó el corte se entera en el
 * acto y los demás, como mucho, en este plazo.
 */
const CACHE_MS = 5000;

const missingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE';
const missingColumn = (error) => error?.code === 'ER_BAD_FIELD_ERROR';

export function isSessionCurrent(payload, version) {
  return Number(payload?.sv || 0) >= Number(version || 0);
}

/**
 * El último corte de cada quién: `all` es el general, `byUser` el de cada
 * persona y `latest` el más reciente de todos, que es con el que se firma.
 */
export function summariseCuts(rows) {
  const cuts = { latest: 0, all: 0, byUser: new Map() };
  for (const row of rows) {
    const version = Number(row.version || 0);
    cuts.latest = Math.max(cuts.latest, version);
    if (row.user_id == null) cuts.all = Math.max(cuts.all, version);
    else cuts.byUser.set(Number(row.user_id), Math.max(cuts.byUser.get(Number(row.user_id)) || 0, version));
  }
  return cuts;
}

/** El corte que le toca a una persona: el general o el suyo, el más reciente. */
export function cutFor(cuts, userId) {
  return Math.max(cuts.all, cuts.byUser.get(Number(userId)) || 0);
}

export class SessionService {
  #cuts = null;
  #readAt = 0;

  async #readRows() {
    try {
      return await db('session_revocations').select('user_id').max('id as version').groupBy('user_id');
    } catch (error) {
      if (missingTable(error)) return [];
      if (!missingColumn(error)) throw error;
      // Falta la migración que agrega `user_id`: hasta ahí todo corte es general.
      return db('session_revocations').max('id as version');
    }
  }

  /**
   * Suma lo leído a lo que ya se sabía, nunca lo reemplaza: una lectura que
   * empezó antes de un corte puede terminar después de él.
   */
  #merge(rows) {
    const sabido = this.#cuts
      ? [
        { user_id: null, version: this.#cuts.all },
        ...[...this.#cuts.byUser].map(([userId, version]) => ({ user_id: userId, version }))
      ]
      : [];
    this.#cuts = summariseCuts([...sabido, ...rows]);
    this.#readAt = Date.now();
    return this.#cuts;
  }

  /** La versión con la que se firma una sesión nueva, leída de la base. */
  async freshVersion() {
    return this.#merge(await this.#readRows()).latest;
  }

  /** La versión mínima que tiene que traer el token de esta persona. */
  async currentVersion(userId) {
    if (this.#cuts === null || Date.now() - this.#readAt >= CACHE_MS) {
      try {
        this.#merge(await this.#readRows());
      } catch (error) {
        // Un tropiezo de la base no puede echar a todo el equipo: vale lo
        // último que se supo. Sin nada sabido, que lo resuelva quien llama.
        if (this.#cuts === null) throw error;
      }
    }
    return cutFor(this.#cuts, userId);
  }

  /** Cierra todas las sesiones del panel. Devuelve la versión nueva. */
  async revokeAll({ actorId }) {
    return this.#revoke({ revoked_by: actorId }, null);
  }

  /** Cierra las sesiones de una sola persona. Devuelve la versión nueva. */
  async revokeUser({ userId, actorId }) {
    return this.#revoke({ revoked_by: actorId, user_id: Number(userId) }, Number(userId));
  }

  async #revoke(row, userId) {
    let id;
    try {
      [id] = await db('session_revocations').insert({ ...row, created_at: new Date() });
    } catch (error) {
      if (!missingTable(error) && !missingColumn(error)) throw error;
      const pendiente = new Error('Falta aplicar la migración pendiente (npm run migrate) en el servidor.');
      pendiente.status = 503;
      throw pendiente;
    }
    const { latest } = this.#merge([{ user_id: userId, version: id }]);

    // Una sesión cerrada no puede seguir sonando en el teléfono. Al volver a
    // entrar, la app registra el dispositivo de nuevo. Si esto falla, el corte
    // ya está hecho y es lo que importa.
    try {
      const dispositivos = db('device_tokens');
      if (userId !== null) dispositivos.where({ user_id: userId });
      await dispositivos.del();
    } catch (error) {
      console.error('❌ [Sesiones] No se pudieron dar de baja los dispositivos:', error.message);
    }
    return latest;
  }
}

/** Una sola instancia: el login, el middleware y el corte comparten la caché. */
export const sessionService = new SessionService();
