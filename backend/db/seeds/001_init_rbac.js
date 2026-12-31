import bcrypt from 'bcryptjs';

/**
 * Siembra el esquema de roles y permisos inicial:
 * - Un permiso por herramienta: son exactamente los botones del menú lateral.
 * - Roles "Administrador" (todo), "Setter" y "Closer" (las dos mitades del área
 *   comercial) y "Comercial" (el puesto único de antes, que sigue existiendo
 *   para los equipos que no están partidos).
 * - Un usuario administrador por defecto para el primer acceso.
 *
 * La lista de permisos es la MISMA que arman las migraciones. Este seed borra
 * `permissions` y la vuelve a escribir, así que una lista corta acá deja una
 * base recién sembrada sin Finanzas, Contratos ni Carreras aunque sus
 * migraciones ya hayan corrido.
 *
 * Credenciales por defecto (CAMBIAR después del primer login):
 *   Email:    admin@tesisperu.local
 *   Password: admin123
 */
const PERMISOS = [
  { key: 'leads.view', label: 'Funnel de Ventas' },
  { key: 'leads.manage_all', label: 'Ver y asignar todos los leads (jefe comercial)' },
  { key: 'leads.routing', label: 'Reparto automático de leads' },
  { key: 'leads.report', label: 'Reporte de Leads (trazabilidad de etapas)' },
  { key: 'notices.send', label: 'Avisos al equipo (enviar notificaciones)' },
  { key: 'marketing.email', label: 'Email marketing (escribir y enviar campañas de correo)' },
  { key: 'setter.view', label: 'Setter Funnel' },
  { key: 'setter.view_all', label: 'Ver todos los leads del Setter Funnel (no solo los asignados)' },
  { key: 'setter.filter_assignee', label: 'Filtrar el Setter Funnel por responsable (ver el tablero de cada persona)' },
  { key: 'database.view', label: 'Base de Datos' },
  { key: 'campaigns.view', label: 'Campañas' },
  { key: 'campaigns.messages', label: 'Campañas: historial de conversaciones por lead' },
  { key: 'webhooks.view', label: 'Webhooks' },
  { key: 'social.view', label: 'Interacciones (Facebook)' },
  { key: 'instagram.view', label: 'Instagram' },
  { key: 'whatsapp.view', label: 'WhatsApp' },
  { key: 'bot.manage', label: 'Personalidad del Bot' },
  { key: 'availability.view', label: 'Disponibilidad' },
  { key: 'documents.view', label: 'Documentos' },
  { key: 'projects.view', label: 'Proyectos' },
  { key: 'projects.pay', label: 'Pagos al equipo del proyecto (ver y asignar montos)' },
  { key: 'deliverables.view', label: 'Entregables' },
  { key: 'calendar.view', label: 'Calendario' },
  { key: 'collections.view', label: 'Cobranzas' },
  { key: 'finance.view', label: 'Finanzas (Ingresos y Egresos)' },
  { key: 'finance.verify', label: 'Verificar ingresos (Finanzas)' },
  { key: 'reports.general', label: 'Reporte General (gerencia)' },
  { key: 'reports.setters', label: 'Reporte de Setters (desempeño del equipo)' },
  { key: 'contracts.manage', label: 'Contratos' },
  { key: 'contracts.signed', label: 'Contratos Firmados (archivo de lo firmado)' },
  { key: 'careers.manage', label: 'Catálogo de Carreras' },
  { key: 'schedules.manage', label: 'Horarios del equipo (ver y editar el de cualquiera)' },
  { key: 'attendance.view', label: 'Asistencia del equipo (marcas y ubicación de cada persona)' },
  { key: 'roles.manage', label: 'Roles y Permisos' },
  { key: 'sessions.manage', label: 'Control de acceso: cerrar sesiones y horario de ingreso de cada usuario' }
];

const ROLES = [
  {
    name: 'Administrador',
    description: 'Acceso completo a todas las herramientas internas',
    permissions: PERMISOS.map((p) => p.key)
  },
  {
    name: 'Comercial',
    description: 'Acceso al funnel de ventas (leads)',
    permissions: ['leads.view', 'setter.view', 'database.view', 'documents.view', 'availability.view', 'whatsapp.view', 'collections.view', 'calendar.view']
  },
  {
    name: 'Setter',
    description: 'Califica y agenda: Setter Funnel, WhatsApp e interacciones de redes',
    permissions: ['setter.view', 'whatsapp.view', 'instagram.view', 'social.view', 'availability.view', 'collections.view', 'calendar.view']
  },
  {
    name: 'Closer',
    description: 'Cierra la venta: Funnel de Ventas, documentos y contratos',
    permissions: ['leads.view', 'documents.view', 'contracts.manage', 'contracts.signed', 'availability.view', 'whatsapp.view', 'collections.view', 'calendar.view']
  },
  {
    name: 'Gestor de Proyectos',
    description: 'Coordina los proyectos: equipo, entregables y pagos al equipo',
    permissions: ['projects.view', 'projects.pay', 'deliverables.view']
  }
];

export async function seed(knex) {
  await knex('role_permissions').del();
  await knex('users').del();
  await knex('permissions').del();
  await knex('roles').del();

  await knex('permissions').insert(PERMISOS);
  const insertados = await knex('permissions').select('id', 'key');
  const idPorClave = new Map(insertados.map((p) => [p.key, p.id]));

  let adminRoleId = null;
  for (const rol of ROLES) {
    const [roleId] = await knex('roles').insert({ name: rol.name, description: rol.description });
    if (rol.name === 'Administrador') adminRoleId = roleId;
    const filas = rol.permissions
      .map((key) => idPorClave.get(key))
      .filter(Boolean)
      .map((permissionId) => ({ role_id: roleId, permission_id: permissionId }));
    if (filas.length > 0) await knex('role_permissions').insert(filas);
  }

  const passwordHash = await bcrypt.hash('admin123', 10);
  await knex('users').insert({
    name: 'Administrador',
    email: 'admin@tesisperu.local',
    password_hash: passwordHash,
    role_id: adminRoleId
  });
}
