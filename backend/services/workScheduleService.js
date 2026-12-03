import { db } from '../db/connection.js';
import { cleanBlocks } from './workSchedule.js';

/**
 * El horario de asistencia semanal de cada persona: en qué bloques de media
 * hora trabaja y si ese rato está presencial o virtual.
 *
 * Es de cada quien y para sí mismo —igual que "Mi perfil" y que "Mi
 * Disponibilidad"—, así que **ningún método recibe el id por la red**: lo
 * recibe de la ruta, que lo saca del token. Ver la nota de `/api/work-schedule`
 * en `server.js`.
 *
 * Las reglas de qué se acepta viven en `workSchedule.js`, aparte y sin base de
 * datos, para poder probarlas: acá solo está el acceso a los datos.
 */
export class WorkScheduleService {
  /** El horario de esta persona, ordenado como se dibuja la grilla. */
  async getByUser(userId) {
    const rows = await db('work_schedule')
      .select('day_of_week', 'start_time', 'modality')
      .where({ user_id: userId })
      .orderBy(['day_of_week', 'start_time']);

    // `start_time` es CHAR(5), pero MySQL puede devolver "09:00:00" si algún
    // día la columna cambia de tipo: se recorta acá para que la pantalla
    // compare siempre contra la misma forma que pinta.
    return rows.map((row) => ({
      day_of_week: row.day_of_week,
      start_time: String(row.start_time).slice(0, 5),
      modality: row.modality
    }));
  }

  /**
   * Reemplaza el horario entero por los bloques recibidos.
   *
   * Guardado tipo "foto completa" y no un diff incremental, igual que
   * `advisor_availability` y que el banco de closers: la pantalla es una
   * grilla que se pinta y se borra libremente, y un diff sería más difícil de
   * predecir que de escribir — además de dejar la puerta abierta a que un
   * bloque borrado sobreviva porque el cliente se olvidó de mandarlo.
   *
   * Va en una transacción porque el borrado y el alta son la misma operación:
   * si el insert falla a mitad de camino, quedarse sin horario es peor que no
   * haber guardado.
   */
  async replaceForUser(userId, blocks, { actorId = null } = {}) {
    const limpios = cleanBlocks(blocks);
    const rows = limpios.map((bloque) => ({
      user_id: userId,
      day_of_week: bloque.dayOfWeek,
      start_time: bloque.startTime,
      modality: bloque.modality,
      updated_by: actorId
    }));

    await db.transaction(async (trx) => {
      await trx('work_schedule').where({ user_id: userId }).del();
      if (rows.length > 0) await trx('work_schedule').insert(rows);
    });

    return this.getByUser(userId);
  }
}
