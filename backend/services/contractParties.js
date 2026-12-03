/**
 * Quiénes firman el contrato del lado del cliente, y cómo se nombran en el
 * documento.
 *
 * Hay contratos que firman dos o más personas —dos tesistas que trabajan
 * juntos, el asesorado y su apoderado— y el documento tiene que nombrarlas a
 * todas en la comparecencia y darle a cada una su línea de firma.
 *
 * El cliente principal vive en `contracts.client_*` y los demás en
 * `contract_parties` (ver su migración: mudar el primero habría obligado a
 * reescribir los marcadores, el bloque de firmas y el módulo de Documentos).
 * Esa asimetría se resuelve **acá y una sola vez**: `allClientParties()`
 * devuelve la lista completa y ningún otro sitio tiene que saber de dónde
 * sale cada uno.
 *
 * Las reglas son puras y están aparte del servicio para poder probarlas: de
 * ellas depende lo que dice un papel que alguien firma.
 */

/** Lo máximo que entra en cada columna, igual que `contracts.client_*`. */
const MAX = { name: 255, dni: 30, address: 255, email: 255, phone: 30 };

const trim = (value, max) => {
  const text = String(value ?? '').trim();
  return text ? text.slice(0, max) : null;
};

/**
 * Las partes adicionales listas para guardar: numeradas 1..n en el orden
 * recibido, así que mover una fila arriba o abajo cambia el orden en que se
 * imprime y en que aparece su firma.
 *
 * **Una parte sin nombre se descarta.** Un DNI o un domicilio sueltos no
 * identifican a nadie y no se pueden poner sobre una línea de firma; es la
 * misma regla por la que una entrega sin descripción no entra en el
 * cronograma. Lo demás es opcional a propósito: al redactar el contrato se
 * sabe a quién se suma antes que su documento.
 */
export function cleanParties(rows) {
  return (rows || [])
    .map((row) => ({
      name: trim(row?.name, MAX.name),
      dni: trim(row?.dni, MAX.dni),
      address: trim(row?.address, MAX.address),
      email: trim(row?.email, MAX.email),
      phone: trim(row?.phone, MAX.phone)
    }))
    .filter((row) => row.name)
    .map((row, index) => ({ ...row, position: index + 1 }));
}

/**
 * Todas las personas que firman del lado del cliente, el principal primero.
 *
 * El principal entra aunque le falte el nombre —el documento imprime una línea
 * para llenar a mano, que es lo que hace hoy— porque un contrato sin cliente
 * sigue teniendo una parte que firma; una parte adicional, en cambio, no
 * existe sin nombre (`cleanParties()` ni la guarda).
 */
export function allClientParties(contract) {
  const principal = {
    name: contract?.client_name || null,
    dni: contract?.client_dni || null,
    address: contract?.client_address || null,
    email: contract?.client_email || null,
    phone: contract?.client_phone || null
  };

  const otras = (contract?.parties || []).map((row) => ({
    name: row.name || null,
    dni: row.dni || null,
    address: row.address || null,
    email: row.email || null,
    phone: row.phone || null
  }));

  return [principal, ...otras];
}

/**
 * Une una lista en castellano: "A", "A y B", "A, B y C".
 *
 * Lo vacío se descarta en vez de dejar un hueco: con dos firmantes y un solo
 * DNI cargado, "12345678 y " es peor que "12345678" — el documento ya tiene
 * su forma de decir que un dato falta (la línea para llenar a mano).
 */
export function joinEs(values) {
  const limpios = (values || []).map((v) => String(v ?? '').trim()).filter(Boolean);
  if (limpios.length === 0) return null;
  if (limpios.length === 1) return limpios[0];
  return `${limpios.slice(0, -1).join(', ')} y ${limpios[limpios.length - 1]}`;
}

/** El valor de un campo de TODAS las partes, unido para un marcador. */
export function joinField(contract, field) {
  return joinEs(allClientParties(contract).map((party) => party[field]));
}

/**
 * La comparecencia completa del lado del cliente, persona por persona:
 *
 *   «Dany Pérez, identificado(a) con DNI 12345678, con domicilio en Jr. X 123;
 *    y Juan Soto, identificado(a) con DNI 87654321»
 *
 * Es lo que necesita un texto de apertura que quiera nombrarlas bien, y por
 * eso es un marcador aparte (`{{clientes}}`): unir los campos por separado
 * —los nombres por un lado y los DNI por otro— alcanza para una frase corta,
 * pero a nadie le queda claro qué documento es de quién.
 *
 * De cada persona se dice **solo lo que se sabe**: sin DNI no se escribe
 * "identificado con DNI ____" sino que se omite el inciso. Un contrato que
 * afirma un dato en blanco es peor que uno que no lo menciona.
 */
export function partiesSentence(contract) {
  const frases = allClientParties(contract)
    .filter((party) => party.name || party.dni || party.address)
    .map((party) => {
      const incisos = [party.name || '____________________'];
      if (party.dni) incisos.push(`identificado(a) con DNI ${party.dni}`);
      if (party.address) incisos.push(`con domicilio en ${party.address}`);
      return incisos.join(', ');
    });

  if (frases.length === 0) return null;
  if (frases.length === 1) return frases[0];
  // Punto y coma entre personas: dentro de cada una ya hay comas, y con comas
  // en los dos niveles no se distingue dónde termina una y empieza la otra.
  return `${frases.slice(0, -1).join('; ')}; y ${frases[frases.length - 1]}`;
}
