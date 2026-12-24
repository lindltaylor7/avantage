import { db } from '../db/connection.js';

/**
 * El corte de sesiones del panel interno.
 *
 * El JWT es stateless: firmado, vale sus 8 horas y no hay lista de sesiones que
 * vaciar. Por eso cada token lleva la **versión de sesión** vigente al firmarse
 * (`sv`), y cerrar todas es subir esa versión: los anteriores dejan de valer.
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

export function isSessionCurrent(payload, version) {
  return Number(payload?.sv || 0) >= Number(version || 0);
}

export class SessionService {
  #version = null;
  #readAt = 0;

  /** La versión vigente leída de la base. Sin la tabla todavía, 0: nada cortado. */
  async freshVersion() {
    let version = 0;
    try {
      const row = await db('session_revocations').max('id as version').first();
      version = Number(row?.version || 0);
    } catch (error) {
      if (!missingTable(error)) throw error;
    }
    // Nunca hacia atrás: una lectura que empezó antes de un corte puede
    // terminar después de él.
    this.#version = Math.max(this.#version || 0, version);
    this.#readAt = Date.now();
    return this.#version;
  }

  async currentVersion() {
    if (this.#version !== null && Date.now() - this.#readAt < CACHE_MS) return this.#version;
    try {
      return await this.freshVersion();
    } catch (error) {
      // Un tropiezo de la base no puede echar a todo el equipo: vale lo último
      // que se supo. Sin nada sabido, que lo resuelva quien llama.
      if (this.#version === null) throw error;
      return this.#version;
    }
  }

  /** Cierra todas las sesiones del panel. Devuelve la versión nueva. */
  async revokeAll({ userId }) {
    let id;
    try {
      [id] = await db('session_revocations').insert({ revoked_by: userId, created_at: new Date() });
    } catch (error) {
      if (!missingTable(error)) throw error;
      const pendiente = new Error('Falta aplicar la migración pendiente (npm run migrate) en el servidor.');
      pendiente.status = 503;
      throw pendiente;
    }
    this.#version = Math.max(this.#version || 0, Number(id));
    this.#readAt = Date.now();

    // Una sesión cerrada no puede seguir sonando en el teléfono. Al volver a
    // entrar, la app registra el dispositivo de nuevo. Si esto falla, el corte
    // ya está hecho y es lo que importa.
    try {
      await db('device_tokens').del();
    } catch (error) {
      console.error('❌ [Sesiones] No se pudieron dar de baja los dispositivos:', error.message);
    }
    return this.#version;
  }
}

/** Una sola instancia: el login, el middleware y el corte comparten la caché. */
export const sessionService = new SessionService();
