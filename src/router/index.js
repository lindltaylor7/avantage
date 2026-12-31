import { createRouter, createWebHistory } from 'vue-router';
import HomeView from '../views/HomeView.vue';
import LoginView from '../views/LoginView.vue';
import DashboardView from '../views/DashboardView.vue';
import LeadsView from '../views/LeadsView.vue';
import DatabaseView from '../views/DatabaseView.vue';
import ProjectsLayout from '../views/ProjectsLayout.vue';
import ProjectsEmptyView from '../views/ProjectsEmptyView.vue';
import ProjectDetailView from '../views/ProjectDetailView.vue';
import DeliverablesView from '../views/DeliverablesView.vue';
import RolesView from '../views/RolesView.vue';
import ProfileView from '../views/ProfileView.vue';
import WorkScheduleView from '../views/WorkScheduleView.vue';
import WorkSchedulesView from '../views/WorkSchedulesView.vue';
import AttendanceView from '../views/AttendanceView.vue';
import CareersView from '../views/CareersView.vue';
import LeadRoutingView from '../views/LeadRoutingView.vue';
import LeadReportView from '../views/LeadReportView.vue';
import GeneralReportView from '../views/GeneralReportView.vue';
import BotPerformanceView from '../views/BotPerformanceView.vue';
import SetterReportView from '../views/SetterReportView.vue';
import NoticesView from '../views/NoticesView.vue';
import EmailMarketingView from '../views/EmailMarketingView.vue';
import MetaWebhookTestView from '../views/MetaWebhookTestView.vue';
import SocialInteractionsView from '../views/SocialInteractionsView.vue';
import WhatsAppView from '../views/WhatsAppView.vue';
import AvailabilityView from '../views/AvailabilityView.vue';
import BotScriptView from '../views/BotScriptView.vue';
import SetterFunnelView from '../views/SetterFunnelView.vue';
import InstagramInteractionsView from '../views/InstagramInteractionsView.vue';
import CampaignsView from '../views/CampaignsView.vue';
import FinanceView from '../views/FinanceView.vue';
import CollectionsView from '../views/CollectionsView.vue';
import CalendarView from '../views/CalendarView.vue';
import ContractsView from '../views/ContractsView.vue';
import SignedContractsView from '../views/SignedContractsView.vue';
import DocumentsView from '../views/DocumentsView.vue';
import PortalLoginView from '../views/portal/PortalLoginView.vue';
import PortalActivateView from '../views/portal/PortalActivateView.vue';
import PortalForgotPasswordView from '../views/portal/PortalForgotPasswordView.vue';
import PortalResetPasswordView from '../views/portal/PortalResetPasswordView.vue';
import PortalProjectsView from '../views/portal/PortalProjectsView.vue';
import PortalProjectDetailView from '../views/portal/PortalProjectDetailView.vue';
import PortalProfileView from '../views/portal/PortalProfileView.vue';
import { isAuthenticated, hasPermission } from '../auth.js';
import { isClientAuthenticated } from '../clientAuth.js';
import { refreshSessionOnce } from '../apiClient.js';
import { startRouteLoading, finishRouteLoading, finishAppBoot } from '../loadingState.js';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    // Sistema interno: la puerta de entrada es el login, no el evaluador
    // público. El evaluador sigue existiendo, solo que ya no es la portada.
    { path: '/', redirect: () => (isAuthenticated() ? { name: 'dashboard' } : { name: 'login' }) },
    { path: '/evaluador-tesis', name: 'home', component: HomeView },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/dashboard', name: 'dashboard', component: DashboardView, meta: { requiresAuth: true } },
    /*
     * "Mi perfil" no lleva `permission`, como "Mi horario" acá abajo y por la
     * misma razón: todo el mundo tiene una cuenta con una contraseña y una foto, así
     * que un permiso para entrar al propio perfil habría que darle a todos — y
     * el día que a alguien se le olvide dárselo, esa persona se queda sin poder
     * cambiar su contraseña. La ruta no recibe ningún id: el perfil que se edita
     * es el del token (ver /api/profile en server.js).
     */
    { path: '/admin/perfil', name: 'profile', component: ProfileView, meta: { requiresAuth: true } },
    /*
     * "Mi horario" tampoco lleva `permission`, y por lo mismo: es la jornada
     * de cada quien sobre sí mismo, así que un permiso para declarar la propia
     * habría que dárselo a todos. La ruta no recibe ningún id — el horario que
     * se edita es el del token (ver /api/work-schedule en server.js).
     */
    { path: '/admin/horario', name: 'work-schedule', component: WorkScheduleView, meta: { requiresAuth: true } },
    /*
     * El lado administrador del anterior. Este SÍ lleva permiso: ver y editar
     * la jornada de otra persona es administración del panel, no la propia
     * cuenta, y tiene que poder darse y quitarse.
     */
    { path: '/admin/horarios', name: 'work-schedules', component: WorkSchedulesView, meta: { requiresAuth: true, permission: 'schedules.manage' } },
    { path: '/admin/asistencia', name: 'attendance', component: AttendanceView, meta: { requiresAuth: true, permission: 'attendance.view' } },
    { path: '/admin/database', name: 'database', component: DatabaseView, meta: { requiresAuth: true, permission: 'database.view' } },
    { path: '/admin/leads', name: 'leads', component: LeadsView, meta: { requiresAuth: true, permission: 'leads.view' } },
    { path: '/admin/setter-funnel', name: 'setter-funnel', component: SetterFunnelView, meta: { requiresAuth: true, permission: 'setter.view' } },
    { path: '/admin/reporte-leads', name: 'lead-report', component: LeadReportView, meta: { requiresAuth: true, permission: 'leads.report' } },
    { path: '/admin/reporte-general', name: 'general-report', component: GeneralReportView, meta: { requiresAuth: true, permission: 'reports.general' } },
    { path: '/admin/reporte-setters', name: 'setter-report', component: SetterReportView, meta: { requiresAuth: true, permission: 'reports.setters' } },
    { path: '/admin/avisos', name: 'notices', component: NoticesView, meta: { requiresAuth: true, permission: 'notices.send' } },
    /*
     * Email marketing. El permiso es propio (`marketing.email`) y no
     * `campaigns.view`: aquel son cifras de inversión y se mira, esto escribe a
     * los clientes con el nombre de la empresa arriba — ver la cabecera de su
     * migración, que explica además por qué no se siembra a nadie.
     */
    { path: '/admin/email-marketing', name: 'email-marketing', component: EmailMarketingView, meta: { requiresAuth: true, permission: 'marketing.email' } },
    /*
     * Proyectos es maestro-detalle: `ProjectsLayout` dibuja la columna con la
     * lista y las hijas ocupan el panel de la derecha. Son rutas anidadas y no
     * dos estados de una pantalla para que `/admin/projects/:id` siga siendo
     * una dirección de verdad — la usan el aviso de proyecto nuevo, el correo
     * del equipo y los enlaces que la gente ya tiene guardados.
     *
     * El permiso se declara UNA vez, en la madre: `to.meta` llega fusionado
     * con el de todas las rutas que coinciden, así que el guard lo ve igual en
     * las hijas. Repetirlo sería dos sitios que se pueden separar.
     */
    {
      path: '/admin/projects',
      component: ProjectsLayout,
      meta: { requiresAuth: true, permission: 'projects.view' },
      children: [
        { path: '', name: 'projects', component: ProjectsEmptyView },
        { path: ':id', name: 'project-detail', component: ProjectDetailView, props: true }
      ]
    },
    { path: '/admin/entregables', name: 'deliverables', component: DeliverablesView, meta: { requiresAuth: true, permission: 'deliverables.view' } },
    { path: '/admin/roles', name: 'roles', component: RolesView, meta: { requiresAuth: true, permission: 'roles.manage' } },
    { path: '/admin/carreras', name: 'careers', component: CareersView, meta: { requiresAuth: true, permission: 'careers.manage' } },
    { path: '/admin/reparto', name: 'lead-routing', component: LeadRoutingView, meta: { requiresAuth: true, permission: 'leads.routing' } },
    { path: '/admin/webhooks', name: 'webhooks', component: MetaWebhookTestView, meta: { requiresAuth: true, permission: 'webhooks.view' } },
    { path: '/admin/social', name: 'social', component: SocialInteractionsView, meta: { requiresAuth: true, permission: 'social.view' } },
    { path: '/admin/instagram', name: 'instagram', component: InstagramInteractionsView, meta: { requiresAuth: true, permission: 'instagram.view' } },
    { path: '/admin/campaigns', name: 'campaigns', component: CampaignsView, meta: { requiresAuth: true, permission: 'campaigns.view' } },
    { path: '/admin/calendario', name: 'calendar', component: CalendarView, meta: { requiresAuth: true, permission: 'calendar.view' } },
    { path: '/admin/cobranzas', name: 'collections', component: CollectionsView, meta: { requiresAuth: true, permission: 'collections.view' } },
    { path: '/admin/finance', name: 'finance', component: FinanceView, meta: { requiresAuth: true, permission: 'finance.view' } },
    { path: '/admin/contracts', name: 'contracts', component: ContractsView, meta: { requiresAuth: true, permission: 'contracts.manage' } },
    { path: '/admin/contratos-firmados', name: 'signed-contracts', component: SignedContractsView, meta: { requiresAuth: true, permission: 'contracts.signed' } },
    { path: '/admin/documents', name: 'documents', component: DocumentsView, meta: { requiresAuth: true, permission: 'documents.view' } },
    { path: '/admin/whatsapp', name: 'whatsapp', component: WhatsAppView, meta: { requiresAuth: true, permission: 'whatsapp.view' } },
    { path: '/admin/availability', name: 'availability', component: AvailabilityView, meta: { requiresAuth: true, permission: 'availability.view' } },
    { path: '/admin/rendimiento-bot', name: 'bot-performance', component: BotPerformanceView, meta: { requiresAuth: true, permission: 'bot.manage' } },
    { path: '/admin/bot-script', name: 'bot-script', component: BotScriptView, meta: { requiresAuth: true, permission: 'bot.manage' } },

    // Portal de clientes: login independiente del panel interno (ver clientAuth.js).
    { path: '/portal/login', name: 'portal-login', component: PortalLoginView },
    { path: '/portal/activar', name: 'portal-activate', component: PortalActivateView },
    { path: '/portal/olvide-password', name: 'portal-forgot', component: PortalForgotPasswordView },
    { path: '/portal/restablecer', name: 'portal-reset', component: PortalResetPasswordView },
    { path: '/portal', name: 'portal-home', component: PortalProjectsView, meta: { requiresClientAuth: true } },
    { path: '/portal/perfil', name: 'portal-profile', component: PortalProfileView, meta: { requiresClientAuth: true } },
    { path: '/portal/proyectos/:id', name: 'portal-project', component: PortalProjectDetailView, props: true, meta: { requiresClientAuth: true } }
  ]
});

router.beforeEach(async (to) => {
  startRouteLoading();

  if (to.meta.requiresClientAuth && !isClientAuthenticated()) {
    return { name: 'portal-login', query: { redirect: to.fullPath } };
  }

  if (!to.meta.requiresAuth) return true;

  if (!isAuthenticated()) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }

  // Permisos al día (y token reemitido si cambiaron) antes de evaluar el
  // permiso de la ruta y de que la vista llame a la API.
  await refreshSessionOnce();
  if (!isAuthenticated()) return { name: 'login', query: { redirect: to.fullPath } };

  if (to.meta.permission && !hasPermission(to.meta.permission)) {
    return { name: 'dashboard' };
  }

  return true;
});

router.afterEach(() => {
  finishRouteLoading();
  setTimeout(() => {
    finishAppBoot();
  }, 240);
});

router.onError(() => {
  finishRouteLoading();
  finishAppBoot();
});

export default router;
