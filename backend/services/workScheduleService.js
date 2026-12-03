import { db } from '../db/connection.js';
import { cleanBlocks, countByModality } from './workSchedule.js';
import { avatarUrlFor } from './userService.js';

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

  /*
   * ===================================================================
   * EL LADO DEL ADMINISTRADOR (módulo «Horarios del equipo»)
   * ===================================================================
   */

  /**
   * El horario de varias personas en UNA consulta.
   *
   * Lo pide el listado del administrador, que muestra el resumen de todo el
   * equipo: una consulta por persona dentro de un bucle multiplica los viajes
   * a la base por cada cuenta que exista. Es la misma razón por la que
   * `advisorAvailabilityService.getByUsers()` existe al lado de `getByUser()`.
   */
  async getByUsers(userIds) {
    const ids = [...new Set((userIds || []).map(Number).filter(Number.isInteger))];
    if (ids.length === 0) return [];

    const rows = await db('work_schedule')
      .select('user_id', 'day_of_week', 'start_time', 'modality')
      .whereIn('user_id', ids)
      .orderBy(['user_id', 'day_of_week', 'start_time']);

    return rows.map((row) => ({
      user_id: row.user_id,
      day_of_week: row.day_of_week,
      start_time: String(row.start_time).slice(0, 5),
      modality: row.modality
    }));
  }

  /**
   * Todo el panel con su horario resumido: cuántos bloques de cada modalidad
   * tiene cada quien, cuándo se tocó por última vez y quién lo tocó.
   *
   * Son **todos los usuarios y no solo los que ya tienen horario**: la pregunta
   * que trae a alguien a esta pantalla es "¿a quién le falta?", y una lista que
   * solo muestra a los que ya lo cargaron es la que no la contesta. Quien no
   * tenga nada viaja con sus contadores en cero y `has_schedule: false`, que es
   * lo que la pantalla usa para decirlo con todas las letras en vez de dejar la
   * fila en blanco.
   *
   * El orden es alfabético y no por actividad: es una lista en la que se busca
   * a una persona por su nombre.
   */
  async rosterForScreen() {
    const usuarios = await db('users')
      .leftJoin('roles', 'roles.id', 'users.role_id')
      .select('users.id', 'users.name', 'users.email', 'users.avatar_filename', 'roles.name as role_name')
      .orderBy('users.name', 'asc');

    const bloques = await this.getByUsers(usuarios.map((usuario) => usuario.id));
    const porUsuario = new Map();
    for (const bloque of bloques) {
      if (!porUsuario.has(bloque.user_id)) porUsuario.set(bloque.user_id, []);
      porUsuario.get(bloque.user_id).push(bloque);
    }

    /*
     * Cuándo se tocó cada horario y quién lo tocó: una consulta para toda la
     * lista, no una por fila.
     *
     * Se ordena por fecha y se queda el PRIMERO de cada persona, en vez de un
     * `GROUP BY` con `MAX()` sobre las dos columnas: el máximo de un nombre es
     * el último alfabéticamente, no el autor del cambio más reciente. Hoy da
     * igual —`replaceForUser()` escribe todas las filas de una persona con el
     * mismo sello—, pero una consulta que acierta por casualidad es la que
     * miente el día que eso cambie.
     */
    const sellos = await db('work_schedule as w')
      .leftJoin('users as autor', 'autor.id', 'w.updated_by')
      .select('w.user_id', 'w.updated_at', 'autor.name as updated_by_name')
      .orderBy('w.updated_at', 'desc');
    const selloPorUsuario = new Map();
    for (const fila of sellos) {
      if (!selloPorUsuario.has(fila.user_id)) selloPorUsuario.set(fila.user_id, fila);
    }

    return usuarios.map(({ avatar_filename: avatarFilename, ...usuario }) => {
      const propios = porUsuario.get(usuario.id) || [];
      const sello = selloPorUsuario.get(usuario.id) || {};
      return {
        ...usuario,
        avatar_url: avatarUrlFor(avatarFilename),
        has_schedule: propios.length > 0,
        blocks: countByModality(propios),
        updated_at: sello.updated_at || null,
        updated_by_name: sello.updated_by_name || null
      };
    });
  }
}
