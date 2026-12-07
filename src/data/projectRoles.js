/**
 * Qué roles del panel trabajan proyectos.
 *
 * Es la hermana de `leadRoles.js` y existe por la misma razón: un proyecto
 * **académico** lo lleva el equipo operativo —los que asesoran la tesis—, y el
 * desplegable de «Líder del Proyecto» ofrecía a TODAS las cuentas del panel,
 * así que elegir por error a alguien de ventas o de marketing deja el proyecto
 * a nombre de quien nunca lo va a trabajar. Un proyecto **empresarial**, en
 * cambio, lo puede llevar cualquiera: ahí no hay una especialidad académica que
 * exigir, y acotar la lista sería inventar una regla que el equipo no pidió.
 *
 * Va en un módulo propio —y no dentro de la vista— porque es una regla **pura**
 * y se puede probar sin levantar la app, y porque la misma pregunta la va a
 * hacer cualquier otra pantalla que ofrezca asignar a alguien a un proyecto.
 * Con una copia por pantalla, el día que un rol se llame distinto una ofrecería
 * a una persona y la otra no.
 */

/**
 * Raíces de los nombres de rol que trabajan proyectos académicos. Quien las
 * tenga en el nombre de su rol es a quien se le OFRECE llevar uno.
 *
 * Son raíces y no palabras completas, y se buscan palabra por palabra y por su
 * comienzo: así «Operativo», «Asesor Operativo», «Equipo Operativo»,
 * «Operativa», «Operativos» y «Operaciones» entran solos el día que el equipo
 * los cree. Un rol que no entra es un desplegable sin la persona que de verdad
 * lleva el proyecto, y eso se descubre tarde. No alcanza con que la raíz esté
 * adentro de otra palabra, igual que «Ventanilla» no es «Ventas». Para admitir
 * un rol que se llame de otra forma se agrega su raíz acá, que es el único
 * sitio donde está escrita.
 *
 * «Asesor» a secas queda FUERA a propósito: en este panel también se le llama
 * asesor al closer —su calendario, su disponibilidad, su Meet—, así que
 * incluirla devolvería al desplegable justo a la gente de ventas que esto viene
 * a sacar.
 */
export const PROJECT_ROLE_WORDS = ['operativ', 'operacion'];

/**
 * ¿Esta persona trabaja proyectos académicos?
 *
 * Por el NOMBRE de su rol, y no por el permiso, por lo mismo que `worksLeads()`:
 * no hay ningún permiso que signifique «es del equipo operativo»
 * —`projects.view` lo tienen también los administradores, que lo tienen por
 * tenerlos todos, y cualquiera a quien se le haya dado para mirar—, así que
 * preguntar por el permiso devuelve la lista entera, que es exactamente el
 * problema. El permiso contesta quién puede ABRIR la pantalla; el nombre del
 * rol, quién hace ese trabajo.
 *
 * Esto acota lo que se **ofrece**, no lo que es válido: el servidor sigue
 * aceptando a cualquier usuario como líder o colaborador, así que los proyectos
 * que hoy están a nombre de alguien de otro rol siguen como están y se pueden
 * seguir guardando. Es la misma decisión que tomó `worksLeads()` y por la misma
 * razón: una regla nueva no puede volver inválido lo que el equipo ya decidió.
 */
export function worksProjects(user) {
  const palabras = String(user?.role_name || '')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/);
  return palabras.some((palabra) => PROJECT_ROLE_WORDS.some((raiz) => palabra.startsWith(raiz)));
}

/**
 * A quién se le ofrece llevar ESTE proyecto, según su tipo.
 *
 * - **Empresarial**: todo el directorio. No hay especialidad académica que
 *   exigir, y recortar sería inventar una regla que nadie pidió.
 * - **Académico**: solo el equipo operativo… salvo que NINGÚN rol del panel se
 *   llame de forma operativa, en cuyo caso se ofrece el directorio completo.
 *
 * Ese respaldo no es un detalle: hoy puede no existir todavía un rol
 * «Operativo», y sin él la lista quedaría vacía y no se le podría asignar líder
 * a ningún proyecto académico — con el agravante de que no fallaría nada, el
 * desplegable simplemente estaría vacío. Es la misma salida (y la misma razón)
 * que `assignableTeam` en `commercialTeam.js`, y como allá la pantalla lo
 * **dice** en vez de disimularlo: un filtro que se apaga solo y en silencio es
 * un filtro que nadie entiende.
 */
export function projectAssignees(directory, projectType) {
  const todos = Array.isArray(directory) ? directory : [];
  if (projectType !== 'academico') return todos;
  const operativos = todos.filter(worksProjects);
  return operativos.length > 0 ? operativos : todos;
}

/**
 * ¿Se está ofreciendo el directorio completo en un proyecto académico porque
 * ningún rol coincidió? Es lo que la pantalla usa para explicarlo.
 */
export function projectAssigneesIsFallback(directory, projectType) {
  const todos = Array.isArray(directory) ? directory : [];
  return projectType === 'academico' && todos.length > 0 && !todos.some(worksProjects);
}
