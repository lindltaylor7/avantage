import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECT_TEAM_ROLES,
  isProjectTeamMember,
  projectTeamMembers,
  projectTeamRoleFor
} from '../projectTeam.js';
import * as pantalla from '../../../src/projectTeam.js';

/**
 * Quiénes forman el equipo de un proyecto, y que el espejo de la pantalla diga
 * exactamente lo mismo que el servidor.
 *
 * De esta lista cuelgan dos cosas de la ficha: a quién se le puede fijar un
 * pago y a quién se le puede dar una tarea. El servidor es el que manda —la
 * ruta rechaza con 409 a quien no está en el equipo— y la pantalla es la que
 * decide qué se OFRECE: si se separan, el desplegable ofrece a alguien a quien
 * guardar le va a fallar, que es un error que solo se ve al apretar.
 */

const EQUIPO = {
  leader: { id: 7, name: 'Zulema', avatar_url: null },
  collaborators: [
    { id: 9, name: 'Beto' },
    { id: 4, name: 'Ana' }
  ]
};

test('son los dos papeles acordados, en orden', () => {
  assert.deepEqual(PROJECT_TEAM_ROLES, ['lider', 'colaborador']);
});

test('el papel se deriva del equipo actual y el líder gana sobre colaborador', () => {
  const ids = { leaderId: 7, collaboratorIds: [7, 9] };
  assert.equal(projectTeamRoleFor(7, ids), 'lider');
  assert.equal(projectTeamRoleFor(9, ids), 'colaborador');
  assert.equal(projectTeamRoleFor(12, ids), null);
});

test('sin equipo no hay papel, y un id que no es número tampoco', () => {
  assert.equal(projectTeamRoleFor(3, {}), null);
  assert.equal(projectTeamRoleFor(null, { leaderId: 3 }), null);
  assert.equal(projectTeamRoleFor('abc', { leaderId: 3 }), null);
  assert.equal(isProjectTeamMember(3, {}), false);
  assert.equal(isProjectTeamMember('9', { collaboratorIds: ['9'] }), true);
});

test('la lista es el líder primero y los colaboradores por nombre', () => {
  assert.deepEqual(
    projectTeamMembers(EQUIPO).map((m) => [m.id, m.role]),
    [[7, 'lider'], [4, 'colaborador'], [9, 'colaborador']]
  );
});

test('quien es líder y además colaborador sale UNA vez, como líder', () => {
  const miembros = projectTeamMembers({
    leader: { id: 7, name: 'Zulema' },
    collaborators: [{ id: 7, name: 'Zulema' }, { id: 9, name: 'Beto' }]
  });
  assert.deepEqual(miembros.map((m) => m.id), [7, 9]);
  assert.equal(miembros[0].role, 'lider');
});

test('un proyecto sin equipo devuelve una lista vacía y no revienta', () => {
  assert.deepEqual(projectTeamMembers(), []);
  assert.deepEqual(projectTeamMembers({ leader: null, collaborators: [] }), []);
});

test('cada miembro trae su papel escrito: el color nunca va solo', () => {
  for (const member of projectTeamMembers(EQUIPO)) {
    assert.ok(member.role_label, `${member.name} sin etiqueta de papel`);
  }
});

/* ───────────────────── El espejo dice lo mismo ──────────────────────────── */

test('la pantalla y el servidor arman el MISMO equipo', () => {
  const casos = [
    EQUIPO,
    { leader: null, collaborators: [{ id: 9, name: 'Beto' }] },
    { leader: { id: 7, name: 'Zulema' }, collaborators: [] },
    { leader: { id: 7, name: 'Zulema' }, collaborators: [{ id: 7, name: 'Zulema' }] },
    {},
    // Una fila a medio cargar no puede hacer que las dos listas se separen.
    { leader: { id: null, name: 'Nadie' }, collaborators: [{ id: 4, name: 'Ana' }] }
  ];

  for (const caso of casos) {
    assert.deepEqual(
      pantalla.projectTeamMembers(caso),
      projectTeamMembers(caso),
      `el espejo arma distinto el equipo de ${JSON.stringify(caso)}`
    );
  }
});

test('la pantalla y el servidor dicen el MISMO papel', () => {
  const casos = [
    [7, { leaderId: 7, collaboratorIds: [9] }],
    [9, { leaderId: 7, collaboratorIds: [9] }],
    [12, { leaderId: 7, collaboratorIds: [9] }],
    ['9', { leaderId: 7, collaboratorIds: ['9'] }],
    [null, { leaderId: 7 }],
    ['abc', { leaderId: 7 }],
    [3, {}]
  ];

  for (const [userId, equipo] of casos) {
    assert.equal(
      pantalla.projectTeamRoleFor(userId, equipo),
      projectTeamRoleFor(userId, equipo),
      `el espejo dice otro papel para ${JSON.stringify(userId)}`
    );
  }
});

test('las dos mitades exportan lo mismo', () => {
  // Un export que solo existe de un lado es la forma en que los espejos se
  // separan sin que nada falle: la pantalla importa lo que hay y el día que
  // alguien la cambie, deja de haberlo.
  assert.deepEqual(Object.keys(pantalla).sort(), [
    'PROJECT_TEAM_ROLES',
    'PROJECT_TEAM_ROLE_LABELS',
    'isProjectTeamMember',
    'projectTeamMembers',
    'projectTeamRoleFor'
  ]);
});
