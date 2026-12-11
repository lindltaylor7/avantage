/**
 * Quiénes forman el equipo de un proyecto: el líder y sus colaboradores.
 *
 * Es la pregunta de la que cuelgan tres cosas de la ficha —a quién se le
 * asigna un pago, a quién se le asigna una tarea y en qué orden se lee el
 * equipo— y por eso vive en un solo sitio. Repetida en cada una, el día que el
 * equipo gane un tercer papel una pantalla lo ofrecería y las otras no.
 *
 * Este archivo es el espejo en la pantalla de
 * `backend/services/projectTeam.js`, con un test que los compara caso por
 * caso: el servidor es el que manda —rechaza asignarle una tarea a quien no
 * está en el equipo— y esto es lo que decide qué se OFRECE, que no puede
 * decir algo distinto de lo que el servidor acepta.
 */

/** Los dos papeles del equipo, en el orden en que se leen. */
export const PROJECT_TEAM_ROLES = ['lider', 'colaborador'];

/** Cómo se nombra cada papel en pantalla. */
export const PROJECT_TEAM_ROLE_LABELS = {
  lider: 'Líder',
  colaborador: 'Colaborador'
};

/**
 * El papel de una persona en el equipo de un proyecto, o `null` si no está.
 *
 * Se deriva del equipo ACTUAL y nunca se guarda: con el papel escrito en una
 * fila, cambiar de líder dejaría al anterior rotulado «Líder» para siempre y
 * la misma pantalla diría dos cosas distintas (misma razón que `is_locked` de
 * un hito y que el porcentaje de un pago de la planilla).
 *
 * El líder gana sobre colaborador: hay proyectos donde la misma persona figura
 * en los dos lados, y entonces es **una** sola entrada con el papel más alto,
 * como el círculo del líder en la tabla de Proyectos, que no se repite.
 */
export function projectTeamRoleFor(userId, { leaderId = null, collaboratorIds = [] } = {}) {
  const id = Number(userId);
  if (!Number.isFinite(id)) return null;
  if (Number(leaderId) === id) return 'lider';
  return collaboratorIds.some((candidate) => Number(candidate) === id) ? 'colaborador' : null;
}

/** ¿Esta persona trabaja este proyecto? */
export function isProjectTeamMember(userId, team) {
  return projectTeamRoleFor(userId, team) !== null;
}

/**
 * El equipo como lista ordenada: el líder primero y los colaboradores por
 * nombre, cada uno con su papel.
 *
 * Es una sola lista y no dos porque el líder y los colaboradores son el mismo
 * trabajo repartido: con una lista por puesto, el día que cambie la regla una
 * pantalla ofrecería a alguien que la otra no (la misma razón por la que el
 * desplegable de Líder y el de Colaboradores de la ficha salen de
 * `projectAssignees()`).
 *
 * Quien figura como líder y además como colaborador sale **una vez**.
 */
export function projectTeamMembers({ leader = null, collaborators = [] } = {}) {
  const miembros = [];
  const vistos = new Set();

  const sumar = (person, role) => {
    const id = Number(person?.id);
    if (!Number.isFinite(id) || vistos.has(id)) return;
    vistos.add(id);
    miembros.push({
      id,
      name: person.name,
      avatar_url: person.avatar_url || null,
      role,
      role_label: PROJECT_TEAM_ROLE_LABELS[role]
    });
  };

  if (leader) sumar(leader, 'lider');
  for (const collaborator of [...collaborators].sort((a, b) => String(a?.name).localeCompare(String(b?.name)))) {
    sumar(collaborator, 'colaborador');
  }

  return miembros;
}
