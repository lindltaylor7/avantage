/**
 * Cómo se agrupan los permisos en Perfiles. Es solo presentación: cualquier
 * permiso se le puede dar a cualquier rol, y el que no figure acá sale en
 * «Otras herramientas» en vez de desaparecer.
 */
export const PERMISSION_GROUPS = [
  { label: 'Proyectos', keys: ['projects.view', 'projects.pay', 'deliverables.view'] },
  {
    label: 'Ventas y leads',
    keys: ['leads.view', 'leads.manage_all', 'leads.routing', 'leads.report', 'setter.view',
      'setter.view_all', 'setter.filter_assignee', 'database.view', 'calendar.view', 'availability.view']
  },
  { label: 'Finanzas y cobranza', keys: ['finance.view', 'finance.verify', 'collections.view'] },
  { label: 'Documentos y contratos', keys: ['documents.view', 'contracts.manage', 'contracts.signed'] },
  {
    label: 'Marketing y mensajes',
    keys: ['campaigns.view', 'campaigns.messages', 'marketing.email', 'webhooks.view', 'social.view',
      'instagram.view', 'whatsapp.view', 'bot.manage']
  },
  { label: 'Reportes', keys: ['reports.general', 'reports.setters'] },
  {
    label: 'Administración',
    keys: ['roles.manage', 'sessions.manage', 'schedules.manage', 'attendance.view', 'notices.send', 'careers.manage']
  }
];

export const OTHER_GROUP = 'Otras herramientas';

/** Los permisos repartidos en grupos, sin grupos vacíos. */
export function groupPermissions(permissions) {
  const byKey = new Map(permissions.map((p) => [p.key, p]));
  const known = new Set(PERMISSION_GROUPS.flatMap((g) => g.keys));
  return [
    ...PERMISSION_GROUPS.map((g) => ({
      label: g.label,
      items: g.keys.map((key) => byKey.get(key)).filter(Boolean)
    })),
    { label: OTHER_GROUP, items: permissions.filter((p) => !known.has(p.key)) }
  ].filter((g) => g.items.length > 0);
}

/**
 * En qué se aparta lo elegido para una persona de lo que ya le da su rol, con
 * la forma que espera el servidor: `{ clave: true | false }`.
 */
export function overridesFor(permissions, roleIds, selectedIds) {
  const fromRole = new Set(roleIds);
  const selected = new Set(selectedIds);
  return Object.fromEntries(
    permissions
      .filter((p) => fromRole.has(p.id) !== selected.has(p.id))
      .map((p) => [p.key, selected.has(p.id)])
  );
}
