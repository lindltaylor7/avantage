import jwt from 'jsonwebtoken';
import { accessScheduleService } from '../services/accessScheduleService.js';
import { blockedMessage } from '../services/accessSchedule.js';
import { isSessionCurrent, sessionService } from '../services/sessionService.js';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

/** `sessionVersion` es la versión de sesión vigente (ver `sessionService.js`). */
export function signToken(user, sessionVersion = 0) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role, permissions: user.permissions, sv: sessionVersion },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

/**
 * Exige una sesión válida (token JWT) y adjunta el usuario decodificado a req.user.
 * Vale si la firma es buena, es del panel y no la alcanzó un cierre.
 */
export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'No autenticado.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }

  // El token del portal de clientes se firma con el mismo secreto y su `id` es
  // el de otra tabla: aceptado acá, entraría como el usuario del panel que
  // tenga ese mismo número.
  if (payload.type === 'client') {
    return res.status(401).json({ error: 'Sesión inválida.' });
  }

  let version;
  let blockedBy;
  try {
    version = await sessionService.currentVersion(payload.id);
    blockedBy = await accessScheduleService.blockedBy(payload);
  } catch (err) {
    console.error('❌ [Auth] No se pudo comprobar la sesión:', err.message);
    return res.status(503).json({ error: 'No se pudo comprobar la sesión. Intenta de nuevo.' });
  }
  if (!isSessionCurrent(payload, version)) {
    return res.status(401).json({ error: 'Un administrador cerró esta sesión. Vuelve a iniciar sesión.' });
  }
  // También a quien ya estaba adentro: mirándolo solo en el login, entrar un
  // minuto antes de la hora de salida daría ocho horas más.
  if (blockedBy) {
    return res.status(401).json({ error: blockedMessage(blockedBy) });
  }

  req.user = payload;
  next();
}

/**
 * Exige que el usuario autenticado tenga el permiso indicado (una "herramienta" habilitada por su rol).
 */
export function requirePermission(key) {
  return (req, res, next) => {
    if (!req.user?.permissions?.includes(key)) {
      return res.status(403).json({ error: 'No tienes permiso para acceder a este recurso.' });
    }
    next();
  };
}

/**
 * Exige al menos UNO de varios permisos. Lo necesitan las rutas que son la
 * misma acción vista desde dos módulos: atar un avance a una cuota se hace
 * desde Proyectos (`projects.view`) y desde Entregables (`deliverables.view`),
 * y duplicar el endpoint solo para cambiarle el permiso dejaría dos sitios
 * donde arreglar la próxima regla.
 */
export function requireAnyPermission(...keys) {
  return (req, res, next) => {
    const granted = req.user?.permissions || [];
    if (!keys.some((key) => granted.includes(key))) {
      return res.status(403).json({ error: 'No tienes permiso para acceder a este recurso.' });
    }
    next();
  };
}

const CLIENT_JWT_EXPIRES_IN = '30d';

/**
 * Token del portal de clientes: namespace de auth separado del panel interno
 * (`type: 'client'`) para que un JWT de staff nunca sirva en `/api/portal/*`
 * ni viceversa, aunque compartan el mismo secreto. Sesión larga (30 días)
 * porque es un cliente entrando desde su celular, no un operador.
 */
export function signClientToken(account) {
  return jwt.sign(
    { type: 'client', id: account.id, email: account.email, name: account.name },
    JWT_SECRET,
    { expiresIn: CLIENT_JWT_EXPIRES_IN }
  );
}

/** Exige una sesión válida del portal de clientes y adjunta el cliente a req.client. */
export function requireClientAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'No autenticado.' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.type !== 'client') {
      return res.status(401).json({ error: 'Sesión inválida.' });
    }
    req.client = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }
}

/**
 * Token corto (10 min) que viaja como `state` en el flujo OAuth de Google:
 * identifica a qué usuario pertenece la conexión cuando Google redirige de
 * vuelta a /api/google/callback, un request de navegador plano que no lleva
 * el header Authorization de la sesión.
 *
 * `target` dice QUÉ se está conectando, porque el callback es uno solo y las
 * conexiones son dos cosas distintas: la de cada asesor con su propio
 * calendario (`'user'`, la de siempre) y la cuenta única de la empresa para el
 * calendario de Entregables (`'deliverables'`). Va firmado con el resto del
 * state y no como parámetro suelto en la URL de retorno: de él depende en qué
 * tabla se guarda el token, así que no puede venir de algo que se pueda
 * escribir a mano.
 */
export function signGoogleOAuthState(userId, target = 'user') {
  return jwt.sign({ userId, target }, JWT_SECRET, { expiresIn: '10m' });
}

/** El `state` ya verificado: `{ userId, target }`. */
export function verifyGoogleOAuthState(state) {
  const payload = jwt.verify(state, JWT_SECRET);
  return { userId: payload.userId, target: payload.target || 'user' };
}
