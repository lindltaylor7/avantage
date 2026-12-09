/**
 * Cuánto se le paga a cada persona que TRABAJA un proyecto.
 *
 * Las reglas puras del módulo: qué papel tiene cada quien en el equipo, qué se
 * acepta como monto y cómo se arma la lista que ve la pantalla. Van acá y no
 * dentro del servicio para poder probarlas sin base de datos, igual que
 * `incomeSplit.js`, `boardQualification.js` o `contractParties.js`.
 *
 * Lo que esto guarda es el **compromiso** y no la plata que salió —la misma
 * distinción que `finance_salaries` hace entre `acuerdo` y `pago`—, así que
 * nada de acá resta en el Resumen Financiero: el desembolso se registra en
 * Finanzas → Salarios, con su estado, su cuenta y sus comprobantes.
 */

/** Los dos papeles del equipo de un proyecto, en el orden en que se leen. */
export const TEAM_PAY_ROLES = ['lider', 'colaborador'];

/**
 * Cómo se nombra cada papel en pantalla.
 *
 * `externo` no es un tercer papel del equipo: es la persona que tiene un monto
 * acordado y ya no figura en el proyecto (se le cambió el líder, se la quitó
 * de colaboradores). Se nombra con todas las letras en vez de dejar la celda
 * en blanco, por la misma razón que el «No asignado» de Cobranzas: un acuerdo
 * sin papel se lee como un error de carga y lo que es, es algo que hay que
 * resolver —pagarlo o quitarlo—.
 */
export const TEAM_PAY_ROLE_LABELS = {
  lider: 'Líder',
  colaborador: 'Colaborador',
  externo: 'Ya no está en el equipo'
};

/**
 * El papel de una persona en el equipo de un proyecto, o `null` si no está.
 *
 * Se deriva del equipo actual y nunca se guarda: con el papel escrito en la
 * fila, cambiar de líder dejaría al anterior rotulado «Líder» para siempre y
 * la misma pantalla diría dos cosas distintas (misma razón que `is_locked` de
 * un hito y que el porcentaje de un pago de la planilla).
 *
 * El líder gana sobre colaborador: hay proyectos donde la misma persona figura
 * en los dos lados, y entonces es **una** fila con el papel más alto —como el
 * círculo del líder en la tabla de Proyectos, que no se repite.
 */
export function teamPayRoleFor(userId, { leaderId = null, collaboratorIds = [] } = {}) {
  const id = Number(userId);
  if (!Number.isFinite(id)) return null;
  if (Number(leaderId) === id) return 'lider';
  return collaboratorIds.some((candidate) => Number(candidate) === id) ? 'colaborador' : null;
}

/**
 * Normaliza el monto que llega de la pantalla.
 *
 * Tres respuestas y no dos, el mismo reparto que `normalizeProjectType()` y
 * `normalizeLossReason()`:
 *   - `null`  → «no vino nada»: es borrar el acuerdo, no un acuerdo de cero.
 *     Un cero guardado afirma que a esa persona no se le paga, que es un
 *     dato distinto de que todavía nadie lo decidió.
 *   - `undefined` → vino algo que no es un monto (texto, negativo, cero
 *     escrito a mano). Se contesta con un 400 en vez de caer en un valor por
 *     defecto: de este número cuelga lo que alguien va a cobrar.
 *   - un número positivo con dos decimales.
 *
 * El negativo se **rechaza** y no se pasa por `Math.abs()` como en la planilla:
 * allá el signo es una convención de almacenamiento (un salario es un egreso)
 * y el formulario lo pide en positivo, así que el valor absoluto protege de un
 * signo mal puesto. Acá no hay ninguna convención que proteger —el importe es
 * positivo por definición— y un «-500» es alguien que escribió otra cosa.
 */
export function normalizeTeamPayAmount(value) {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return undefined; // undefined = no es un monto
  return Math.round(amount * 100) / 100;
}

/** El texto de la nota, recortado y vacío = sin nota. */
export function normalizeTeamPayNotes(value) {
  if (value === null || value === undefined) return null;
  return String(value).trim().slice(0, 500) || null;
}

/**
 * La lista que ve la pantalla: **todo el equipo**, tenga monto o no, más quien
 * tenga un monto y ya no esté en el equipo.
 *
 * Que salgan también los que no tienen monto no es un adorno: la pregunta que
 * trae a alguien a esta tarjeta es «¿a quién le falta?», y una lista con solo
 * los ya asignados es justo la que no la contesta (misma decisión que la lista
 * de «Horarios del equipo», que trae a todas las cuentas y no solo a las que
 * ya cargaron su jornada).
 *
 * El orden es líder → colaboradores por nombre → acuerdos de quien ya no está,
 * al final: es el orden en que se lee el equipo, y lo que hay que resolver no
 * puede quedar mezclado entre medio.
 */
export function buildTeamPayRoster({ leader = null, collaborators = [], rows = [] } = {}) {
  const amounts = new Map(rows.map((row) => [Number(row.user_id), row]));
  const used = new Set();

  const entry = (person, role) => {
    const id = Number(person.id);
    used.add(id);
    const row = amounts.get(id) || null;
    return {
      user_id: id,
      name: person.name,
      avatar_url: person.avatar_url || null,
      role,
      role_label: TEAM_PAY_ROLE_LABELS[role],
      amount: row ? Number(row.amount) : null,
      notes: row?.notes || null,
      updated_at: row?.updated_at || null,
      updated_by_name: row?.updated_by_name || null
    };
  };

  const members = [];
  if (leader) members.push(entry(leader, 'lider'));
  for (const collaborator of [...collaborators].sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    if (used.has(Number(collaborator.id))) continue; // el líder que además figura como colaborador no se repite
    members.push(entry(collaborator, 'colaborador'));
  }

  for (const row of rows) {
    const id = Number(row.user_id);
    if (used.has(id)) continue;
    members.push({
      user_id: id,
      name: row.user_name,
      avatar_url: row.avatar_url || null,
      role: 'externo',
      role_label: TEAM_PAY_ROLE_LABELS.externo,
      amount: Number(row.amount),
      notes: row.notes || null,
      updated_at: row.updated_at || null,
      updated_by_name: row.updated_by_name || null
    });
  }

  return members;
}

/**
 * Las cifras de la tarjeta: cuánto se comprometió, entre cuántos, y a cuántos
 * del equipo todavía no se les asignó nada.
 *
 * `sinAsignar` cuenta solo a los que SIGUEN en el equipo: quien ya salió no es
 * alguien a quien falte asignarle, y contarlo mandaría a completar una fila
 * que lo que necesita es borrarse.
 *
 * La suma se hace en céntimos y se divide al final: sumando flotantes,
 * 333,33 + 333,33 + 333,34 no da 1000 y el total de la tarjeta queda diciendo
 * un céntimo de menos que las filas que tiene encima.
 */
export function teamPayTotals(members) {
  let centimos = 0;
  let conMonto = 0;
  let sinAsignar = 0;
  for (const member of members) {
    if (member.amount === null || member.amount === undefined) {
      if (member.role !== 'externo') sinAsignar += 1;
      continue;
    }
    centimos += Math.round(Number(member.amount) * 100);
    conMonto += 1;
  }
  return { total: centimos / 100, conMonto, sinAsignar };
}
