import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from '../db/connection.js';
import { subscriptionState } from '../services/metaLeadReconciliationService.js';

/**
 * ¿Por qué la conciliación de Meta contesta «(#190) This method must be called
 * with a Page Access Token»?
 *
 * Solo LEE: todas las llamadas son GET y no toca una sola fila, ni acá ni en
 * Meta. Contesta las cuatro preguntas que la pantalla de Conciliación no puede
 * contestar justamente porque el token falla antes de llegar a ellas:
 *
 *   1. ¿Qué TIPO de token hay configurado? Es la causa más común y la más
 *      confusa: un token de usuario de sistema con los permisos en verde pasa
 *      el `debug_token` como válido y falla toda llamada de alcance de página.
 *      «Válido» y «sirve para esto» son dos cosas distintas.
 *   2. ¿Tiene los permisos que cada parte necesita? Son tres y hacen cosas
 *      distintas: sin `leads_retrieval` no se recupera un solo lead (lo grave),
 *      sin `pages_manage_ads` no se listan los formularios (la comparación
 *      queda corta) y sin `pages_manage_metadata` no se puede comprobar la
 *      suscripción (no se sabe si Meta está avisando).
 *   3. ¿Está ESTA Página suscrita a NUESTRA app con el campo `leadgen`? No es
 *      lo mismo que ver `leadgen` marcado en Webhooks > Página dentro de la
 *      app: ahí se declara a qué campos escucha la app, y acá se pregunta si
 *      la Página se lo está mandando. Con lo primero puesto y lo segundo no,
 *      Meta no llama al webhook, no hay error en ningún log y el CRM se ve
 *      igual que un día sin campañas.
 *   4. ¿Qué formularios hay y cuántos leads de cada uno llegaron al CRM?
 *      Incluidos los que nunca entregaron ninguno, que son los que la
 *      conciliación no mira hoy y por eso no figuran ni como faltantes.
 *
 * Ninguna comprobación detiene a las demás: son preguntas independientes y
 * cortar en la primera que falla esconde justo el dato que explica el resto
 * (misma razón por la que un closer con el token caído no apaga el banco de
 * horas). Al final imprime un veredicto con lo que hay que hacer, en orden.
 *
 * Uso:
 *   node backend/scripts/diagnosticarMetaToken.js            # token, permisos, suscripción y formularios
 *   node backend/scripts/diagnosticarMetaToken.js --leads    # además cuenta los leads que Meta tiene de cada formulario
 *
 * `--leads` va detrás de una bandera porque cuesta una llamada por página de
 * cada formulario: para saber si el token sirve no hace falta, y lo que no
 * hace falta no se le pide a una API de la que dependemos.
 *
 * El token NUNCA se imprime: solo su longitud y sus últimos cuatro caracteres,
 * que es lo que hace falta para saber cuál de los que andan dando vueltas es
 * el que está puesto.
 */

const GRAPH_API_VERSION = process.env.META_GRAPH_API_VERSION || 'v21.0';
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;
const TOKEN = process.env.META_PAGE_ACCESS_TOKEN || '';
const CONTAR_LEADS = process.argv.includes('--leads');

/** Tope de páginas al contar leads. Lo que se recorte se dice, nunca se calla. */
const MAX_PAGINAS = 20;

/**
 * Los permisos que de verdad usa este módulo, con qué deja de funcionar sin
 * cada uno. Escritos acá y no deducidos de la respuesta de Meta: el reflejo
 * ante un 403 es pedir todos los permisos y reautorizar la app, y eso amplía
 * el alcance del token a ciegas.
 */
const PERMISOS = [
  { scope: 'leads_retrieval', para: 'traer los leads de un formulario', sin: 'no se recupera NINGÚN lead perdido' },
  { scope: 'pages_show_list', para: 'resolver la Página desde /me/accounts', sin: 'hay que definir META_PAGE_ID a mano' },
  { scope: 'pages_manage_ads', para: 'listar todos los formularios', sin: 'solo se comparan los que ya tienen leads en el CRM' },
  { scope: 'pages_manage_metadata', para: 'leer la suscripción al webhook', sin: 'no se puede comprobar si Meta está avisando' }
];

const problemas = [];
const avisos = [];

function recortarToken(valor) {
  const texto = String(valor || '');
  if (!texto) return '(vacío)';
  return `${texto.length} caracteres, termina en …${texto.slice(-4)}`;
}

/**
 * Una llamada a la Graph API que **no lanza**: devuelve el dato o el error de
 * Meta tal cual, sin traducirlo. El mensaje de Meta es lo único que dice qué
 * corregir, y traducido no se puede buscar en su documentación.
 */
async function graph(path, params = {}) {
  const url = new URL(path.startsWith('http') ? path : `${GRAPH_BASE}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  if (!url.searchParams.has('access_token')) url.searchParams.set('access_token', TOKEN);

  try {
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok) {
      const error = data?.error || {};
      return { ok: false, error: `${error.code || response.status}: ${error.message || 'error desconocido'}` };
    }
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: `no se pudo llamar a la Graph API (${error.message})` };
  }
}

console.log('═'.repeat(72));
console.log(' DIAGNÓSTICO DEL TOKEN DE META  ·  solo lectura');
console.log('═'.repeat(72));
console.log(`\nGraph API: ${GRAPH_API_VERSION}`);

// ── 0. Qué hay configurado ───────────────────────────────────────────────────
console.log('\n▶ 0. Variables de entorno');
console.log(`   META_PAGE_ACCESS_TOKEN  ${recortarToken(TOKEN)}`);
console.log(`   META_PAGE_ID            ${process.env.META_PAGE_ID || '(sin definir — se resuelve por /me/accounts)'}`);
console.log(`   META_APP_ID             ${process.env.META_APP_ID || '(sin definir — no se puede distinguir NUESTRA app de otra suscrita)'}`);

if (!TOKEN) {
  /*
   * «No hay token» dicho a secas manda a buscar en el sitio equivocado.
   *
   * Un script lanzado a mano por SSH lee el `.env`; la app en producción la
   * arranca Passenger, que además le inyecta las variables configuradas en el
   * panel del hosting. Las dos fuentes son distintas y pueden discrepar, y eso
   * produce justo el caso que más confunde: la pantalla de Conciliación
   * devuelve un error DE Meta —o sea que el servidor sí tiene token— mientras
   * esto dice que no hay ninguno. Por eso se imprime QUÉ archivo se leyó y si
   * la variable está ausente o presente pero vacía: son dos cosas distintas y
   * se arreglan distinto.
   */
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
  const existe = fs.existsSync(envPath);
  let declarada = null;
  if (existe) {
    try {
      const linea = fs.readFileSync(envPath, 'utf8')
        .split(/\r?\n/)
        .find((fila) => fila.trim().startsWith('META_PAGE_ACCESS_TOKEN='));
      declarada = linea ? (linea.split('=').slice(1).join('=').trim().length > 0) : null;
    } catch {
      declarada = null;
    }
  }

  console.log('\n❌ Este script no ve ningún token. Antes de tocar nada, dónde miró:\n');
  console.log(`   Archivo .env   ${envPath}`);
  console.log(`                  ${existe ? 'existe' : 'NO existe'}`);
  if (existe) {
    console.log(`   La variable    ${declarada === null ? 'no está declarada en ese archivo' : declarada ? 'está declarada y CON valor (entonces el fallo es otro: revisá que no haya comillas ni espacios)' : 'está declarada pero VACÍA'}`);
  }
  console.log('\n   Si la pantalla de Conciliación sí devuelve un error de Meta (#190, token inválido…),');
  console.log('   entonces el servidor SÍ tiene token y lo recibe por otro lado: en Hostinger las');
  console.log('   variables se cargan desde hPanel > Node.js > Variables de entorno, y Passenger se');
  console.log('   las pasa al proceso de la app. Un script lanzado a mano por SSH no las hereda.\n');
  console.log('   Dos salidas:');
  console.log('   a) Copiá el token desde hPanel y corré esto pasándoselo, sin dejarlo en el historial:');
  console.log('        read -rs META_PAGE_ACCESS_TOKEN && export META_PAGE_ACCESS_TOKEN');
  console.log('        node backend/scripts/diagnosticarMetaToken.js');
  console.log('   b) O tomalo del proceso que ya está corriendo:');
  console.log('        ps -u $USER -o pid,args | grep -i node');
  console.log('        export $(tr \'\\0\' \'\\n\' < /proc/<PID>/environ | grep \'^META_PAGE_ACCESS_TOKEN=\')\n');
  console.log('   Y de paso ya sabés algo: el .env del repo y lo que recibe la app no dicen lo mismo,');
  console.log('   así que conviene dejar el token en un solo sitio o se va a volver a perder.\n');
  await db.destroy().catch(() => {});
  process.exit(0);
}
if (!process.env.META_APP_ID) {
  avisos.push('Sin META_APP_ID, la suscripción no distingue nuestra app de otra suscrita a la misma Página. Otra app con "leadgen" recibe los leads en SU webhook, no en el nuestro, y acá se leería como "conectado".');
}

// ── 1. Qué tipo de token es ──────────────────────────────────────────────────
console.log('\n▶ 1. Tipo de token y permisos');
const debug = await graph('debug_token', { input_token: TOKEN });
let tipoToken = null;
let scopes = [];

if (!debug.ok) {
  console.log(`   ⚠️ No se pudo inspeccionar el token (${debug.error}).`);
  avisos.push('El token no se pudo inspeccionar con debug_token. Suele significar que caducó o que la app lo revocó.');
} else {
  const info = debug.data?.data || {};
  tipoToken = info.type || null;
  scopes = Array.isArray(info.scopes) ? info.scopes : [];
  const caduca = info.expires_at ? new Date(info.expires_at * 1000).toLocaleString('es-PE') : 'no caduca';

  console.log(`   Tipo        ${tipoToken || '(no informado)'}`);
  console.log(`   App         ${info.app_id || '(no informada)'}${info.application ? ` · ${info.application}` : ''}`);
  console.log(`   Válido      ${info.is_valid ? 'sí' : 'NO'}`);
  console.log(`   Caduca      ${caduca}`);
  console.log(`   Perfil      ${info.profile_id || info.user_id || '(no informado)'}`);

  if (tipoToken && tipoToken !== 'PAGE') {
    problemas.push(
      `El token es de tipo ${tipoToken}, no de PÁGINA. Meta lo da por válido y con los permisos en verde, ` +
      'pero rechaza toda llamada de alcance de página con «(#190) This method must be called with a Page Access Token».'
    );
  }

  console.log('\n   Permisos que usa este módulo:');
  for (const permiso of PERMISOS) {
    const tiene = scopes.includes(permiso.scope);
    console.log(`   ${tiene ? '✔' : '✘'} ${permiso.scope.padEnd(22)} ${permiso.para}`);
    if (!tiene) {
      console.log(`     ${' '.repeat(22)} sin él: ${permiso.sin}`);
      if (permiso.scope === 'leads_retrieval') {
        problemas.push('Falta leads_retrieval: con eso no se recupera ni un solo lead perdido, que es lo único para lo que existe la conciliación.');
      } else {
        avisos.push(`Falta ${permiso.scope}: ${permiso.sin}.`);
      }
    }
  }
  if (!scopes.length) {
    console.log('   (debug_token no devolvió la lista de permisos: suele pasar con tokens de usuario de sistema)');
  }
}

// ── 2. A quién pertenece y qué Página se está usando ─────────────────────────
console.log('\n▶ 2. Dueño del token y Página');
const yo = await graph('me', { fields: 'id,name' });
if (yo.ok) {
  console.log(`   /me → ${yo.data.name || '(sin nombre)'} (id ${yo.data.id})`);
} else {
  console.log(`   ⚠️ /me falló (${yo.error}).`);
}

let pageId = process.env.META_PAGE_ID || null;
const cuentas = await graph('me/accounts', { fields: 'id,name' });
if (cuentas.ok) {
  const paginas = cuentas.data?.data || [];
  console.log(`   /me/accounts → ${paginas.length} página(s): ${paginas.map((p) => `${p.name} (${p.id})`).join(', ') || 'ninguna'}`);
  /*
   * Que /me/accounts funcione es, en sí mismo, la prueba de que el token NO es
   * de página: con uno de página esa llamada no devuelve la lista. O sea que
   * la comodidad de resolver la Página sola y el token correcto son
   * excluyentes — de ahí que META_PAGE_ID deje de ser opcional al arreglarlo.
   */
  if (!pageId && paginas[0]?.id) {
    pageId = paginas[0].id;
    console.log(`   (se usa la primera: ${pageId}. Definí META_PAGE_ID para no depender del orden)`);
  }
  if (paginas.length > 1 && !process.env.META_PAGE_ID) {
    avisos.push(`Hay ${paginas.length} páginas y META_PAGE_ID no está definido: la conciliación se queda con la primera que devuelva Meta, que puede no ser la de los formularios.`);
  }
} else {
  console.log(`   /me/accounts falló (${cuentas.error}).`);
  if (!pageId) {
    problemas.push('No se pudo resolver la Página: /me/accounts falló y META_PAGE_ID no está definido. Con un token de PÁGINA esa llamada no sirve, así que META_PAGE_ID pasa a ser obligatorio.');
  }
}

if (!pageId) {
  console.log('\n   Sin id de Página no se puede comprobar nada más. Definí META_PAGE_ID.');
} else {
  console.log(`   Página en uso: ${pageId}`);

  // ── 3. La prueba de fuego: una llamada de alcance de página ───────────────
  console.log('\n▶ 3. Llamada de alcance de página (la que falla hoy)');
  const prueba = await graph(`${pageId}/leadgen_forms`, { fields: 'id', limit: 1 });
  if (prueba.ok) {
    console.log('   ✔ /{page_id}/leadgen_forms responde: el token SÍ tiene alcance de página.');
  } else {
    console.log(`   ✘ /{page_id}/leadgen_forms → ${prueba.error}`);
    console.log('     Este es el error que ves en la pantalla de Conciliación.');
    if (!problemas.length) {
      problemas.push(
        tipoToken
          ? `La llamada de alcance de página falla (${prueba.error}), aunque el token figure como válido.`
          : `La llamada de alcance de página falla (${prueba.error}). Como el token tampoco se pudo inspeccionar, lo más probable es que esté caducado, revocado o mal pegado — no que le falte un permiso.`
      );
    }
  }

  // ── 4. ¿Meta está avisando? ───────────────────────────────────────────────
  console.log('\n▶ 4. Suscripción de la Página al webhook');
  const suscritas = await graph(`${pageId}/subscribed_apps`, { fields: 'id,name,subscribed_fields' });
  if (!suscritas.ok) {
    console.log(`   ⚠️ No se pudo leer (${suscritas.error}).`);
    console.log('     Ojo: ver "leadgen" marcado en la app (Webhooks > Página) NO es esto.');
    console.log('     Allá se declara a qué campos escucha la app; acá se pregunta si la Página se los manda.');
    avisos.push('No se pudo comprobar la suscripción de la Página. Mientras tanto se revisa en Meta > Configuración de la app > Webhooks > Página, y hay que confirmar que la PÁGINA esté suscrita a la app, no solo el campo marcado.');
  } else {
    // La regla vive en el servicio y se importa: una app ajena suscrita a
    // `leadgen` no cuenta como nuestra, y una respuesta sin `subscribed_fields`
    // no se lee como suscrita. Copiada acá, el día que cambie diría otra cosa.
    const estado = subscriptionState(suscritas.data?.data || [], process.env.META_APP_ID || null);
    const icono = estado.estado === 'conectado' ? '✔' : '✘';
    console.log(`   ${icono} Estado: ${estado.estado}`);
    console.log(`     ${estado.detalle}`);
    for (const app of estado.apps) {
      console.log(`     · ${app.nombre || '(sin nombre)'} (${app.id || 's/id'}) → ${app.campos.join(', ') || 'sin campos'}`);
    }
    if (estado.estado !== 'conectado') {
      problemas.push(`La Página no está entregando los leads a nuestro webhook (${estado.estado}). Mientras siga así, los leads nuevos NO entran y lo único que los trae es la conciliación.`);
    }
  }

  // ── 5. Formularios y cuántos leads de cada uno llegaron ───────────────────
  console.log('\n▶ 5. Formularios de la Página vs. lo que hay en el CRM');
  /*
   * Si la base no está a mano, el diagnóstico sigue.
   *
   * Las cuatro preguntas que de verdad explican el «#190» —tipo de token,
   * permisos, suscripción y alcance de página— no necesitan una sola fila
   * nuestra, y son las que hay que poder contestar desde cualquier terminal:
   * la de producción, la de alguien que solo tiene el token, o la propia
   * mientras se prueba un token nuevo. Exigir MySQL para todo convertiría un
   * diagnóstico de Meta en un diagnóstico de nuestra base.
   */
  let porFormulario = new Map();
  let hayBase = true;
  try {
    const enCrm = await db('leads')
      .whereNotNull('meta_form_id')
      .select('meta_form_id')
      .count({ total: '*' })
      .groupBy('meta_form_id');
    porFormulario = new Map(enCrm.map((fila) => [String(fila.meta_form_id), Number(fila.total)]));
  } catch (error) {
    hayBase = false;
    console.log(`   ⚠️ No se pudo consultar la base (${error.message}).`);
    console.log('      Se listan los formularios de Meta igual, sin el cruce contra el CRM.');
    avisos.push('No se pudo leer la base, así que no se comparó cuántos leads de cada formulario llegaron al CRM. Lo demás del diagnóstico no depende de eso.');
  }

  const formularios = [];
  let siguiente = null;
  let paginas = 0;
  let listadoOk = true;

  do {
    const respuesta = siguiente
      ? await graph(siguiente)
      : await graph(`${pageId}/leadgen_forms`, { fields: 'id,name,status', limit: 100 });
    if (!respuesta.ok) {
      listadoOk = false;
      console.log(`   ⚠️ No se pudieron listar los formularios (${respuesta.error}).`);
      if (porFormulario.size) {
        console.log(`      Se muestran solo los ${porFormulario.size} que ya tienen algún lead en el CRM.`);
      } else if (!hayBase) {
        console.log('      Y la base tampoco respondió, así que no queda nada contra qué comparar.');
      } else {
        console.log('      Y en el CRM no hay un solo lead con formulario, así que no queda nada contra qué\n'
          + '      comparar: con el token arreglado esta lista dirá qué formularios existen de verdad.');
      }
      break;
    }
    formularios.push(...(respuesta.data?.data || []));
    siguiente = respuesta.data?.paging?.next || null;
  } while (siguiente && ++paginas < MAX_PAGINAS);

  if (siguiente) {
    avisos.push(`El listado de formularios se cortó en ${MAX_PAGINAS} páginas y quedaban más: lo que sigue no entró en esta comparación.`);
  }

  const lista = listadoOk
    ? formularios.map((form) => ({ id: String(form.id), nombre: form.name || null, estado: form.status || null }))
    : [...porFormulario.keys()].map((id) => ({ id, nombre: null, estado: null }));

  if (lista.length) console.log(`   ${lista.length} formulario(s)${listadoOk ? ' en Meta' : ' conocidos por el CRM'}:\n`);
  for (const form of lista) {
    const propios = porFormulario.get(form.id) || 0;
    let enMeta = null;

    if (CONTAR_LEADS) {
      enMeta = 0;
      let cursor = null;
      let vueltas = 0;
      do {
        const respuesta = cursor ? await graph(cursor) : await graph(`${form.id}/leads`, { fields: 'id', limit: 100 });
        if (!respuesta.ok) { enMeta = `error (${respuesta.error})`; break; }
        enMeta += (respuesta.data?.data || []).length;
        cursor = respuesta.data?.paging?.next || null;
      } while (cursor && ++vueltas < MAX_PAGINAS);
      if (cursor && typeof enMeta === 'number') enMeta = `${enMeta}+ (se cortó en ${MAX_PAGINAS} páginas)`;
    }

    const nombre = form.nombre || '(sin nombre)';
    // Sin base no se escribe «en el CRM: 0»: eso afirmaría que no llegó
    // ninguno, cuando lo que pasa es que no se pudo mirar.
    const crm = hayBase ? `en el CRM: ${propios}` : 'en el CRM: sin dato';
    const marca = hayBase && propios === 0 ? '  ← ningún lead suyo llegó al CRM' : '';
    console.log(`   · ${nombre}`);
    console.log(`     id ${form.id}${form.estado ? ` · ${form.estado}` : ''}`);
    console.log(`     ${crm}${enMeta !== null ? ` · en Meta: ${enMeta}` : ''}${marca}`);
  }

  const vacios = hayBase ? lista.filter((form) => !porFormulario.get(form.id)).length : 0;
  if (listadoOk && vacios > 0) {
    avisos.push(`${vacios} formulario(s) no tienen un solo lead en el CRM. Si alguno estuvo activo, sus leads se perdieron enteros: no figuran ni como faltantes en la pantalla de Conciliación, que solo mira los que ya tienen alguno.`);
  }
  if (!CONTAR_LEADS) {
    console.log('\n   (para ver cuántos leads tiene Meta de cada formulario: --leads)');
  }
}

// ── Veredicto ────────────────────────────────────────────────────────────────
console.log(`\n${'═'.repeat(72)}`);
console.log(' VEREDICTO');
console.log('═'.repeat(72));

if (!problemas.length && !avisos.length) {
  console.log('\n✔ El token es de Página, tiene los permisos y la Página entrega los leads.');
  console.log('  Si igual faltan leads, la causa está después del webhook: corré la');
  console.log('  Conciliación e importá lo que falte (Meta los conserva 90 días).');
} else {
  if (problemas.length) {
    console.log('\n❌ Lo que impide que esto funcione:\n');
    problemas.forEach((texto, i) => console.log(`   ${i + 1}. ${texto}\n`));
  }
  if (avisos.length) {
    console.log('⚠️  Lo que funciona a medias:\n');
    avisos.forEach((texto, i) => console.log(`   ${i + 1}. ${texto}\n`));
  }

  if (!tipoToken) {
    console.log('   Cómo se arregla, en orden:\n');
    console.log('   a) El token no se pudo inspeccionar, así que lo primero es conseguir uno vigente:');
    console.log('      Business Manager > Usuarios del sistema > generar token, con la Página asignada.');
    console.log('   b) Con ese token, sacá el de PÁGINA (que es el que hace falta acá):');
    console.log(`      GET /${GRAPH_API_VERSION}/me/accounts?fields=id,name,access_token&access_token=<TOKEN_NUEVO>`);
    console.log('   c) Poné ESE en META_PAGE_ACCESS_TOKEN y definí también META_PAGE_ID.');
    console.log('   d) Reiniciá el servidor y volvé a correr este diagnóstico.\n');
  } else if (tipoToken !== 'PAGE') {
    console.log('   Cómo se arregla el token, en orden:\n');
    console.log('   a) Sacá el token de PÁGINA con el token actual:');
    console.log(`      GET /${GRAPH_API_VERSION}/me/accounts?fields=id,name,access_token&access_token=<TOKEN_ACTUAL>`);
    console.log('      (la Página tiene que estar asignada al usuario de sistema en Business Manager).');
    console.log('   b) Poné ESE token en META_PAGE_ACCESS_TOKEN.');
    console.log('   c) Definí también META_PAGE_ID: con un token de página, /me/accounts deja de');
    console.log('      funcionar, así que sin esa variable la conciliación no resuelve la Página.');
    console.log('   d) Reiniciá el servidor y volvé a correr este diagnóstico.\n');
  }
}

console.log('   Y un recordatorio sobre con qué comparar: el campo «conversiones» del');
console.log('   Administrador de anuncios NO cuenta envíos de formulario, cuenta el evento de');
console.log('   conversión configurado en la campaña. Para comparar contra el CRM hay que mirar');
console.log('   el reporte de clientes potenciales del formulario.\n');

// Cerrar la conexión no puede ser lo que haga fallar un diagnóstico que ya imprimió todo.
await db.destroy().catch(() => {});
