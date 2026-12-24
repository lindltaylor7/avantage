/** Las reglas puras del horario de ingreso (ver `accessScheduleService.js`). */

/** Quien administra el acceso no puede quedar afuera: no habría quién lo levante. */
export const ACCESS_ADMIN_PERMISSION = 'sessions.manage';

export const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
// El último minuto que deja escribir un campo de hora: se lee «hasta el final del día».
const END_OF_DAY = '23:59';

export function isAccessAdmin(permissions) {
  return (permissions || []).includes(ACCESS_ADMIN_PERMISSION);
}

/** Valida los siete días, lunes primero. Lanza con un mensaje para la pantalla. */
export function normalizeDays(days) {
  if (!Array.isArray(days) || days.length !== 7) {
    throw new Error('El horario debe traer los siete días de la semana.');
  }
  const out = days.map((day, i) => {
    if (!day) return null;
    const { from, to } = day;
    if (!HHMM.test(from || '') || !HHMM.test(to || '')) {
      throw new Error(`Completa la hora de inicio y de fin del ${DAY_NAMES[i]}.`);
    }
    if (from >= to) throw new Error(`El ${DAY_NAMES[i]}, la hora de fin debe ser posterior a la de inicio.`);
    return { from, to };
  });
  if (!out.some(Boolean)) throw new Error('Marca al menos un día en que la persona pueda entrar.');
  return out;
}

/** Día (0 = lunes) y hora de Lima, que es UTC-5 todo el año. */
export function limaClock(now = new Date()) {
  const lima = new Date(now.getTime() - 5 * 3600 * 1000);
  return { day: (lima.getUTCDay() + 6) % 7, time: lima.toISOString().slice(11, 16) };
}

/** ¿Puede estar adentro ahora? Sin horario no hay límite. */
export function isWithinSchedule(days, now = new Date()) {
  if (!days) return true;
  const { day, time } = limaClock(now);
  const range = days[day];
  if (!range) return false;
  return time >= range.from && (time < range.to || range.to === END_OF_DAY);
}

/** Lo que lee quien quedó afuera: sin el horario, parecería un error del panel. */
export function blockedMessage(days, now = new Date()) {
  const { day } = limaClock(now);
  const range = days[day];
  const hoy = range ? `hoy puedes entrar de ${range.from} a ${range.to}` : 'hoy no tienes ingreso habilitado';
  return `Estás fuera de tu horario de ingreso: ${hoy} (hora de Lima). Si necesitas entrar, pídeselo a un administrador.`;
}
