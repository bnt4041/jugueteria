// Lo que hay a su alrededor en el escenario: contarlo, nombrarlo y acercarse.
// Se contesta sin el modelo, que con los números se inventa lo que sea.
import { crearMundo, ESCENARIOS, hueco, MAX_PERSONAS, PERSONA, ponerPersonas } from '../web/simulador.js';
import { plano } from './cuerpo.js';

/** Cómo se llama cada cosa, cómo se la pueden pedir y qué otra cosa es también. */
const NOMBRES = {
  caja: { g: 'f', uno: 'caja', varios: 'cajas', oido: /\bcajas?\b/, tambien: ['cubo'] },
  cubo: { g: 'm', uno: 'cubo', varios: 'cubos', oido: /\b(cubos?|bloques?)\b/, tambien: ['caja'] },
  cilindro: { g: 'm', uno: 'cilindro', varios: 'cilindros', oido: /\b(cilindros?|botes?|latas?|postes?|columnas?)\b/ },
  cono: { g: 'm', uno: 'cono', varios: 'conos', oido: /\bconos?\b/, tambien: ['cilindro'] },
  sofa: { g: 'm', uno: 'sofá', varios: 'sofás', oido: /\b(sofas?|sillon|sillones)\b/ },
  mesa: { g: 'f', uno: 'mesa', varios: 'mesas', oido: /\bmesas?\b/ },
  maceta: { g: 'f', uno: 'maceta', varios: 'macetas', oido: /\b(macetas?|plantas?)\b/, tambien: ['cilindro'] },
  armario: { g: 'm', uno: 'armario', varios: 'armarios', oido: /\b(armarios?|estanterias?)\b/ },
  pelota: { g: 'f', uno: 'pelota', varios: 'pelotas', oido: /\b(pelotas?|balon|balones)\b/ },
  puerta: { g: 'f', uno: 'puerta', varios: 'puertas', oido: /\bpuertas?\b/ },
  ventana: { g: 'f', uno: 'ventana', varios: 'ventanas', oido: /\bventanas?\b/ },
  base: { g: 'f', uno: 'base', varios: 'bases', oido: /\bbase\b/ },
  alfombra: { g: 'f', uno: 'alfombra', varios: 'alfombras', oido: /\balfombras?\b/ },
  cosa: { g: 'f', uno: 'cosa', varios: 'cosas', oido: /\b(cosas?|objetos?|obstaculos?|muebles?)\b/ },
};
/** No son cosas que estorben: no entran al contar «cosas». */
const DEL_CUARTO = new Set(['puerta', 'ventana', 'base', 'alfombra']);

const COLORES = {
  rojo: /\broj[oa]s?\b/, naranja: /\bnaranjas?\b/, marron: /\b(marron|marrones)\b/, amarillo: /\bamarill[oa]s?\b/,
  verde: /\bverdes?\b/, azul: /\b(azul|azules)\b/, morado: /\b(morad[oa]s?|lilas?|violetas?)\b/, rosa: /\brosas?\b/,
  gris: /\b(gris|grises)\b/, blanco: /\bblanc[oa]s?\b/, negro: /\bnegr[oa]s?\b/,
};

function medir(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b), luz = max - d / 2;
  const viveza = d ? d / (1 - Math.abs(2 * luz - 1)) : 0;
  const tono = d ? (60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) + 360) % 360 : 0;
  return { tono, viveza, luz };
}

/** El nombre del color de un «#rrggbb», por su tono. */
export function color(hex) {
  const { tono, viveza, luz } = medir(hex);
  if (viveza < 0.15) return luz > 0.8 ? 'blanco' : luz < 0.2 ? 'negro' : 'gris';
  if (tono < 18 || tono >= 345) return 'rojo';
  if (tono < 36) return viveza < 0.6 && luz < 0.6 ? 'marron' : 'naranja';
  if (tono < 65) return 'amarillo';
  if (tono < 190) return 'verde';
  if (tono < 248) return 'azul';
  return tono < 295 ? 'morado' : 'rosa';
}

/** Un color teja está a medias: vale pedirlo por rojo o por naranja. El primero es como lo llama él. */
function colores(hex) {
  const suyo = color(hex), { tono } = medir(hex);
  const teja = tono >= 10 && tono < 22 && (suyo === 'rojo' || suyo === 'naranja');
  return teja ? [suyo, suyo === 'rojo' ? 'naranja' : 'rojo'] : [suyo];
}

/** «roja», «marrones», «azul»: el color concordado. */
function concordar(nombre, g, varios) {
  if (nombre === 'marron') return varios ? 'marrones' : 'marrón';
  const base = g === 'f' && nombre.endsWith('o') ? `${nombre.slice(0, -1)}a` : nombre;
  return !varios ? base : /[aeiou]$/.test(base) ? `${base}s` : `${base}es`;
}

export function inventario(mundo) {
  const cosas = [];
  const muebles = new Map();
  const de = (hex) => ({ color: color(hex), colores: colores(hex) });
  for (const c of mundo.cosas) {
    if (c.es) muebles.set(c.es, [...(muebles.get(c.es) ?? []), c]);
    else cosas.push({ que: c.tipo === 'caja' ? 'caja' : mundo.escenario === 'eslalon' ? 'cono' : 'cilindro', ...de(c.color), piezas: [c] });
  }
  for (const [que, piezas] of muebles) cosas.push({ que, ...de(piezas[0].color), piezas });
  for (const p of mundo.pelotas) cosas.push({ que: 'pelota', ...de(p.color), piezas: [{ tipo: 'bote', ...p }] });
  for (const a of mundo.adornos) if (a.tipo === 'alfombra') cosas.push({ que: 'alfombra', piezas: [] });
  for (const que of Object.keys(mundo.sitios)) cosas.push({ que, piezas: [] });
  return cosas;
}

const esUn = (cosa, que) => (que === 'cosa' ? !DEL_CUARTO.has(cosa.que) : cosa.que === que || Boolean(NOMBRES[cosa.que].tambien?.includes(que)));
const un = (g) => (g === 'f' ? 'una' : 'un');
const enumerar = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** «2 cajas verdes», «un sofá azul», «la puerta». Sin nombre, «2 verdes», «una morada». */
function contar(cosas, sinNombre = false) {
  const grupos = new Map();
  for (const c of cosas) {
    const clave = `${c.que} ${c.color ?? ''}`;
    grupos.set(clave, { ...c, n: (grupos.get(clave)?.n ?? 0) + 1 });
  }
  return [...grupos.values()].map(({ que, color: tono, n }) => {
    const { g, uno, varios } = NOMBRES[que];
    if (!tono) return `${g === 'f' ? 'la' : 'el'} ${uno}`;
    // Sin el nombre detrás es «uno rojo», no «un rojo».
    return `${n !== 1 ? n : sinNombre && g === 'm' ? 'uno' : un(g)} ${sinNombre ? '' : `${n === 1 ? uno : varios} `}${concordar(tono, g, n > 1)}`;
  });
}

/** El punto libre pegado a unas piezas que menos le cuesta alcanzar desde donde está. */
export function junto(mundo, piezas, desde) {
  const lados = piezas.map((p) => {
    const c = Math.abs(Math.cos(p.giro ?? 0)), s = Math.abs(Math.sin(p.giro ?? 0));
    const mx = p.r ?? (c * p.ancho + s * p.fondo) / 2, my = p.r ?? (s * p.ancho + c * p.fondo) / 2;
    return [p.x - mx, p.x + mx, p.y - my, p.y + my];
  });
  const x0 = Math.min(...lados.map((l) => l[0])), x1 = Math.max(...lados.map((l) => l[1]));
  const y0 = Math.min(...lados.map((l) => l[2])), y1 = Math.max(...lados.map((l) => l[3]));
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const tapado = (p) => {
    const pasos = Math.ceil(Math.hypot(p.x - desde.x, p.y - desde.y) / 0.05);
    for (let i = 2; i < pasos; i++) if (hueco(mundo, desde.x + (p.x - desde.x) * i / pasos, desde.y + (p.y - desde.y) * i / pasos) < 0.12) return true; // media anchura del robot, con un dedo de margen
    return false;
  };
  let mejor = null;
  for (let i = 0; i < 24; i++) {
    const dx = Math.cos(i * Math.PI / 12), dy = Math.sin(i * Math.PI / 12);
    for (let r = 0; r < 4; r += 0.02) {
      const p = { x: cx + dx * r, y: cy + dy * r };
      if (p.x > x0 - 0.16 && p.x < x1 + 0.16 && p.y > y0 - 0.16 && p.y < y1 + 0.16) continue;
      if (Math.abs(p.x) < mundo.ancho / 2 && Math.abs(p.y) < mundo.fondo / 2 && hueco(mundo, p.x, p.y) > 0.13) {
        const coste = Math.hypot(p.x - desde.x, p.y - desde.y) + (tapado(p) ? 3 : 0);
        if (!mejor || coste < mejor.coste) mejor = { coste, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
        break;
      }
    }
  }
  return mejor && { x: mejor.x, y: mejor.y };
}

// Le mandan a algo solo si la cosa va pegada al verbo. «Ponte debajo de la mesa» es un sitio que hay que enseñarle.
const IR = '\\b(busca|buscame|encuentra|localiza|ve|vete|ven|acercate|ponte|muevete|dirigete)\\s+((a|al|hacia|hasta|junto|cerca|de|el|la|los|las|un|una|me|ese|esa)\\s+)*';
const CONTAR = /\bcuant[oa]s\b/;
/** «Cuenta los cilindros», sin «cuántos». «Cuéntame cosas» no es contar. */
const CUENTA_LOS = '\\b(cuenta|contar) ((de nuevo|otra vez|bien) )?(los|las|cuant[oa]s) ';
/** Sobre lo último que ha contado: «¿seguro? revisa». */
const REPASAR = /^(\w+ )??(seguro|segura|estas segur[oa]|revisa(lo)?|comprueba(lo)?|repasa(lo)?|mira(r|lo|rlo)? bien|cuenta (otra vez|de nuevo)|vuelve a contar(lo|los)?)( (revisa|otra vez|de nuevo|bien|por favor|mira(r|lo|rlo)? bien))*$/;

export const pideRepasar = (frase) => REPASAR.test(plano(frase).replace(/[^a-z0-9]+/g, ' ').trim());
// Hasta el final de la frase: «¿qué hay de nuevo?» no pregunta por el cuarto.
const LISTAR = /\b(que (cosas |objetos )?(hay|ves)( (aqui|ahi|alli|alrededor|delante|en (el|este|tu) (cuarto|escenario|sitio)))?$|describe (el|este|tu) (cuarto|escenario|sitio)\b)/;
const HABLA_DE_AQUI = /\b(cuarto|habitacion|escenario|sitio|aqui|alrededor)\b/;

/** El mundo tal como lo tiene delante en el Aula: la semilla 0 es el diseñado y las demás lo cambian. */
export function montarEntorno({ escenario = 'casa', semilla = 0, gente = [] } = {}) {
  const mundo = crearMundo(escenario, semilla || 1, { variar: semilla > 0 });
  ponerPersonas(mundo, gente);
  return mundo;
}

/** Las personas que el navegador dice que hay puestas. El nombre acaba en lo que lee el modelo: solo letras y poco más. */
export function leerGente(lista) {
  return (Array.isArray(lista) ? lista : []).slice(0, MAX_PERSONAS)
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y) && Math.abs(p.x) < 20 && Math.abs(p.y) < 20)
    .map(({ nombre, x, y }, i) => ({ nombre: String(nombre ?? '').replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 24) || `Persona ${i + 1}`, x, y }));
}

const aPersonas = (gente) => enumerar(gente.map((p) => `a ${p.nombre}`));
const quienesEstan = (gente) => `${gente.length > 1 ? 'están' : 'está'} ${enumerar(gente.map((p) => p.nombre))}`;
const ALGUIEN = '(persona|nino|nina|chico|chica|senor|senora|alguien)';

/** Preguntar quién hay, o mandarle a mirar o a ir con alguien. `null` si no va de personas. */
function conLaGente({ t, gente, en, cuerpo, mundo }) {
  const suyo = gente.find((p) => new RegExp(`\\b${plano(p.nombre).replace(/[^a-z0-9 ]+/g, ' ').trim()}\\b`).test(t));
  const quien = suyo || new RegExp(`\\b${ALGUIEN}\\b`).test(t);
  const ir = quien && /\b(ve|vete|ven|anda|acercate|ponte|muevete|dirigete|busca|buscame|encuentra|sigue|saluda)\b/.test(t);
  const mirar = quien && /\b(mira|miras|mirar|donde esta)\b/.test(t);
  const preguntar = /\b(a quien ves|quien(es)? (hay|estan?( (aqui|contigo|ahi|en el cuarto))?$)|hay alguien|cuantas personas|que personas)\b/.test(t)
    || (suyo && /\b(ves a|conoces a|esta ahi|esta aqui)\b/.test(t));
  if (!ir && !mirar && !preguntar) return null;
  const fija = (texto, extra) => ({ fija: { texto, emocion: 'alegre', accion: 'ninguna', ...extra } });
  if (!gente.length) return /\b(hay alguien|cuantas personas|que personas|a quien ves)\b/.test(t) ? fija('Aquí no veo a nadie.', { emocion: 'curioso' }) : null;
  if (!cuerpo.camara) return fija('No tengo cámara, así que no veo quién hay.', { emocion: 'curioso' });
  if (preguntar && !ir && !mirar) return fija(gente.length > 1 ? `Veo a ${gente.length} personas: ${enumerar(gente.map((p) => p.nombre))}.` : `Veo ${aPersonas(gente)}.`);
  const lejos = (p) => (en ? Math.hypot(p.x - en.x, p.y - en.y) : 0);
  const persona = suyo ?? [...gente].sort((a, b) => lejos(a) - lejos(b))[0];
  const sitio = { x: persona.x, y: persona.y };
  if (mirar && !ir) return fija(`Ahí está ${persona.nombre}.`, { accion: 'mirar_persona', punto: sitio });
  if (!cuerpo.ruedas) return fija(`Veo a ${persona.nombre}, pero sin ruedas no puedo ir.`, { emocion: 'curioso' });
  const punto = junto(mundo, [{ tipo: 'bote', r: PERSONA.r, ...sitio }], en ?? mundo.inicio);
  return punto ? fija(`¡Voy con ${persona.nombre}!`, { accion: 'ir_punto', punto }) : fija(`Veo a ${persona.nombre}, pero no encuentro por dónde acercarme.`, { emocion: 'curioso' });
}

/**
 * Llevar la pelota empujándola: a quien nombre o, si no, a quien tenga más cerca.
 * La acción lleva en `punto` dónde está esa persona.
 */
export function traerPelota({ dicho = '', gente = [], en }) {
  const t = plano(dicho);
  const fija = (texto, extra) => ({ texto, emocion: 'alegre', accion: 'ninguna', ...extra });
  if (!gente.length) {
    return /\bconmigo\b/.test(t)
      ? fija('¡A jugar! Si te pones en el cuarto con «Añadir persona», te la paso.', { accion: 'jugar_pelota' })
      : fija('¿Adónde te la llevo? Ponte en el cuarto con «Añadir persona» y te la empujo hasta los pies.', { emocion: 'curioso' });
  }
  const nombrada = gente.find((p) => new RegExp(`\\b${plano(p.nombre).replace(/[^a-z0-9 ]+/g, ' ').trim()}\\b`).test(t));
  const lejos = (p) => (en ? Math.hypot(p.x - en.x, p.y - en.y) : 0);
  const quien = nombrada ?? [...gente].sort((a, b) => lejos(a) - lejos(b))[0];
  const aOtro = /\b(llevale|pasale|tirale|acercale)\b/.test(t) || (!nombrada && gente.length > 1);
  const texto = aOtro ? `¡Voy! Se la llevo a ${quien.nombre} empujándola.` : `¡Voy, ${quien.nombre}! Te la llevo empujando, que no tengo brazos.`;
  return fija(texto, { accion: 'traer_pelota', punto: { x: quien.x, y: quien.y } });
}

/**
 * Lo que contesta si le preguntan por lo que hay o le mandan a algo que no es un sitio enseñado.
 * Devuelve `{ fija }` si ya está contestado, `{ nota }` si conviene que el modelo sepa lo que hay, o nada.
 */
export function mirarEntorno({ dicho, escenario = 'casa', semilla = 0, en, cuerpo, pedido, antes = [], gente = [] }) {
  const limpiar = (frase) => plano(frase).replace(/[^a-z0-9]+/g, ' ').trim();
  const t = limpiar(dicho);
  // Repasar es volver a contestar lo último que le preguntaron, si era sobre lo que hay.
  if (REPASAR.test(t)) {
    const previo = antes.find((frase) => !REPASAR.test(limpiar(frase)));
    const otra = previo && mirarEntorno({ dicho: previo, escenario, semilla, en, cuerpo, gente }).fija;
    return otra && otra.accion === 'ninguna' ? { fija: { ...otra, texto: `Lo he vuelto a mirar. ${otra.texto}` } } : {};
  }
  const tono = Object.keys(COLORES).find((c) => COLORES[c].test(t));
  // «¿Cuántos naranjas hay?» no nombra nada: son cosas.
  const que = Object.keys(NOMBRES).find((k) => NOMBRES[k].oido.test(t)) ?? (tono && CONTAR.test(t) ? 'cosa' : undefined);
  const lista = LISTAR.test(t);
  const mundo = montarEntorno({ escenario, semilla, gente });
  const deGente = conLaGente({ t, gente, en, cuerpo, mundo });
  if (deGente) return deGente;
  // Que el modelo sepa siempre quién está con él, aunque no pregunte.
  const compania = gente.length && cuerpo.camara ? `Contigo en el cuarto virtual ${quienesEstan(gente)}.` : '';
  if (!que && !lista && !HABLA_DE_AQUI.test(t)) return compania ? { nota: compania } : {};

  const todo = inventario(mundo);
  const donde = ESCENARIOS[escenario].nombre;
  const nota = `Estás en «${donde}», un sitio de pruebas. A tu alrededor hay: ${enumerar(contar(todo))}.${compania ? ` ${compania}` : ''}`;

  const cuenta = que && ((CONTAR.test(t) && /\b(hay|ves|cuenta)\b/.test(t)) || new RegExp(CUENTA_LOS + NOMBRES[que].oido.source).test(t));
  // Preguntado de entrada: «en mi casa hay una mesa» no es una pregunta sobre esto.
  const esta = que && new RegExp(`^(\\w+ )?(hay|ves) (algun[oa]?s? |un[oa]?s? |el |la )?${NOMBRES[que].oido.source}`).test(t);
  const deColor = que && que !== 'cosa' && /\bde que color\b/.test(t);
  const ir = que && que !== 'cosa' && !pedido && new RegExp(IR + NOMBRES[que].oido.source).test(t);
  if (!cuenta && !esta && !deColor && !ir && !lista) return cuerpo.camara ? { nota } : {};

  // Si además le mandan moverse, lo anuncia; el movimiento lo pone quien llama.
  const paseo = pedido === 'pasear' ? '¡Voy a dar una vuelta! ' : '';
  const fija = (texto, extra) => ({ fija: { texto: paseo + texto, emocion: 'curioso', accion: 'ninguna', ...extra } });
  if (!cuerpo.camara) return fija('No tengo cámara, así que no veo lo que hay.');
  if (!que || (lista && !cuenta && !ir)) return fija(`Veo ${enumerar(contar(todo))}.${gente.length ? ` Y ${aPersonas(gente)}.` : ''}`);

  const { g, uno, varios } = NOMBRES[que];
  const deEse = todo.filter((c) => esUn(c, que));
  const hallados = tono ? deEse.filter((c) => c.colores?.includes(tono)).map((c) => ({ ...c, color: tono })) : deEse;
  const ningun = `${g === 'f' ? 'ninguna' : 'ningún'} ${uno}${tono ? ` ${concordar(tono, g)}` : ''}`;
  if (!deEse.length) return fija(`Aquí no veo ${ningun}.`);

  if (ir) {
    // Si no lo hay de ese color, va al que hay y lo dice.
    const candidatos = hallados.length ? hallados : deEse;
    const lejos = (c) => (c.piezas.length && en ? Math.hypot(c.piezas[0].x - en.x, c.piezas[0].y - en.y) : 0);
    const cosa = [...candidatos].sort((a, b) => lejos(a) - lejos(b))[0];
    const suyo = NOMBRES[cosa.que];
    const nombre = `${suyo.uno}${cosa.color ? ` ${concordar(cosa.color, suyo.g)}` : ''}`;
    const aviso = hallados.length ? '' : `No veo ${ningun}; hay ${un(suyo.g)} ${nombre}. `;
    const voy = `${aviso}¡Voy ${suyo.g === 'f' ? 'a la' : 'al'} ${nombre}!`;
    if (!cuerpo.ruedas) return fija(`${aviso}Veo ${un(suyo.g)} ${nombre}, pero sin ruedas no puedo ir.`);
    if (Object.hasOwn(mundo.sitios, cosa.que)) return fija(voy, { emocion: 'alegre', accion: `ir_${cosa.que}` });
    if (cosa.que === 'pelota') return fija(voy, { emocion: 'alegre', accion: 'ir_pelota' });
    const punto = cosa.piezas.length && junto(mundo, cosa.piezas, en ?? mundo.inicio);
    return punto ? fija(voy, { emocion: 'alegre', accion: 'ir_punto', punto }) : fija(`Veo ${un(suyo.g)} ${nombre}, pero no encuentro por dónde acercarme.`);
  }

  if (deColor) {
    const tonos = [...new Set(deEse.map((c) => c.color).filter(Boolean))];
    if (!tonos.length) return { nota };
    if (deEse.length === 1) return fija(`${g === 'f' ? 'La' : 'El'} ${uno} es ${concordar(tonos[0], g)}.`);
    return fija(`Veo ${enumerar(contar(deEse))}.`);
  }

  if (!hallados.length) return fija(`Aquí no veo ${ningun}. Veo ${enumerar(contar(deEse))}.`);
  if (esta && !cuenta) return fija(`Sí, veo ${enumerar(contar(hallados))}.`, { emocion: 'alegre' });
  if (hallados.length === 1) return fija(`Solo ${NOMBRES[hallados[0].que].g === 'f' ? 'una' : 'uno'}: veo ${enumerar(contar(hallados))}.`, { emocion: 'alegre' });
  // Si son todas iguales basta con decirlo una vez; si no, se desglosan.
  if (contar(hallados).length === 1) return fija(`Cuento ${contar(hallados)[0]}.`, { emocion: 'alegre' });
  const mismas = que !== 'cosa' && hallados.every((c) => c.que === hallados[0].que);
  const total = `${hallados.length} ${que === 'cosa' ? varios : NOMBRES[hallados[0].que].varios}`;
  return fija(`Cuento ${total}: ${enumerar(contar(hallados, mismas))}.`, { emocion: 'alegre' });
}
