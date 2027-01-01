// A quién y qué conoce de vista. En la ficha va el nombre; los rasgos de cada foto, aparte.
import { randomUUID } from 'node:crypto';
import { plano } from './cuerpo.js';
import { Invalido, texto } from './caracter.js';

export const TIPOS = ['persona', 'cosa'];
/** Parecido mínimo (coseno). El de las caras es el que recomienda SFace. */
export const UMBRAL = { persona: 0.363, cosa: 0.6 };
const MAX_VISTOS = 60;
const MAX_FOTOS = 12;

const parecido = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0); // vienen con longitud 1
const igual = (a, b) => plano(a).trim() === plano(b).trim();

/** El conocido cuyo mejor ejemplo más se parece, si pasa el umbral. */
function elMas(ficha, muestras, rasgos, tipo) {
  let mejor = null;
  for (const m of muestras) {
    const visto = ficha.vistos.find((v) => v.id === m.de && v.tipo === tipo);
    if (!visto) continue;
    const p = parecido(rasgos, m.rasgos);
    if (p >= UMBRAL[tipo] && p > (mejor?.parecido ?? 0)) mejor = { id: visto.id, nombre: visto.nombre, parecido: p };
  }
  return mejor;
}

export function reconocer(ficha, muestras, mirada) {
  const caras = mirada.caras.map((c) => elMas(ficha, muestras, c.rasgos, 'persona'));
  return {
    personas: [...new Set(caras.filter(Boolean).map((c) => c.nombre))],
    desconocidos: caras.filter((c) => !c).length,
    cosa: elMas(ficha, muestras, mirada.cosa, 'cosa'),
  };
}

/** Dónde está cada cara y cómo se llama, y qué tiene en el centro: para enseñar lo que ve. */
export function senalar(ficha, muestras, mirada) {
  return {
    caras: mirada.caras.map((c) => ({ caja: c.caja, nombre: elMas(ficha, muestras, c.rasgos, 'persona')?.nombre ?? null })),
    cosa: elMas(ficha, muestras, mirada.cosa, 'cosa')?.nombre ?? null,
  };
}

/** Guarda otra foto de alguien o de algo. Devuelve el conocido y las muestras que quedan. */
export function aprender(ficha, muestras, { nombre, tipo, foto }, mirada) {
  // En la casilla de enseñar se escribe a veces «me llamo Ana»: el nombre es «Ana».
  const solo = typeof nombre === 'string' ? nombre.replace(/^\s*(esto es|este es|esta es|yo soy|soy|me llamo)\s+/i, '').replace(/[¿?¡!.…]+/g, ' ').trim() : nombre;
  const limpio = texto(solo, 40, 'el nombre');
  if (!TIPOS.includes(tipo)) throw new Invalido('No sé si es una persona o un objeto.');
  if (tipo === 'persona' && !mirada.caras.length) throw new Invalido('No veo ninguna cara. Acércate y mira a la cámara.');

  let visto = ficha.vistos.find((v) => v.tipo === tipo && igual(v.nombre, limpio));
  if (!visto) {
    if (ficha.vistos.length >= MAX_VISTOS) throw new Invalido('Ya conoce demasiadas cosas: olvida alguna.');
    visto = { id: randomUUID().slice(0, 8), nombre: limpio, tipo, fotos: 0, foto: '' };
    ficha.vistos.push(visto);
  }
  const suyas = muestras.filter((m) => m.de === visto.id).slice(-(MAX_FOTOS - 1));
  suyas.push({ de: visto.id, rasgos: tipo === 'persona' ? mirada.caras[0].rasgos : mirada.cosa });
  visto.fotos = suyas.length;
  if (typeof foto === 'string' && foto.startsWith('data:image/jpeg;base64,') && foto.length < 30_000) visto.foto = foto;
  return { visto, muestras: [...muestras.filter((m) => m.de !== visto.id), ...suyas] };
}

export function olvidarVisto(ficha, muestras, id) {
  ficha.vistos = ficha.vistos.filter((v) => v.id !== id);
  return muestras.filter((m) => m.de !== id);
}

// --- Lo que se le dice con la cámara delante --------------------------------

/** «¿Qué es esto?», «¿quién soy?», «mira»: hay que mirar para contestar. */
export function pideMirar(frase) {
  const t = plano(frase).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /\b(que ves|que estas viendo|quien soy|quien es|quien esta|me conoces|me reconoces|me ves|sabes quien|sabes que es|que tengo|reconoces|de que color)\b/.test(t)
    || /\b(que|quien|como|cual|cuantos)\b.*\b(esto|eso|este|esta|ese|esa|aqui)\b/.test(t)
    || /\b(que|quien|cuantos|cuantas|ves|hay|mira)\b.*\ben (la|tu) (camara|pantalla)\b/.test(t)
    || /^(mira|fijate)( (esto|bien|aqui))?$/.test(t);
}

/** «¿Cuántos dedos hay?»: no hay nada que sepa contarlos, y el modelo se lo inventa. */
export function pideDedos(frase) {
  const t = plano(frase);
  return /\bdedos?\b/.test(t) && /\b(cuantos|cuantas|ves|ve|veo|mira|hay|ensenando|levant\w*)\b/.test(t);
}

const ENTRADA = String.raw`^(?:(?:mira|oye|vale|hola)[,!.]?\s+)?`;
const FORMAS = [
  [`${ENTRADA}(?:esto|eso) es\\s+(.+)$`, 'cosa'],
  [`${ENTRADA}(?:este|esta|ese|esa|ésta|éste) es\\s+(.+)$`, null],
  [`${ENTRADA}(?:él|ella) es\\s+(.+)$`, 'persona'],
  [`${ENTRADA}te presento a\\s+(.+)$`, 'persona'],
  [`${ENTRADA}(?:yo\\s+)?(?:soy|me llamo)\\s+(.+)$`, 'soy'],
].map(([patron, tipo]) => [new RegExp(patron, 'iu'), tipo]);
const FAMILIA = /^(papa|mama|abuela|abuelo|tia|tio|prima|primo)$/;
/** Lo que puede venir solo y con mayúscula sin ser el nombre de nadie. */
const NO_ES_NOMBRE = new Set(('si no hola adios vale gracias claro nada nadie bien mal ok okay perfecto genial para calla silencio '
  + 'yo tu el ella esto eso aqui que quien como cuando donde por ya ahora espera oye mira venga bueno nunca siempre').split(' '));

const esNombre = (nombre) => nombre.split(/\s+/).every((p) => !NO_ES_NOMBRE.has(plano(p)) && (/^\p{Lu}/u.test(p) || FAMILIA.test(plano(p))));

/** «Beni.», «Es Ana»: la contestación a «¿cómo te llamas?». `bot` es como se llama él, que no vale. */
export function nombreSuelto(frase, bot = '') {
  if (/[?¿]/.test(frase)) return null;
  const nombre = frase.replace(/[¡!.…]+/g, ' ').trim()
    .replace(/^(?:(?:pues|mira|vale|sí|si|es|yo|soy|me llamo)(?:\s*,\s*|\s+))+/iu, '');
  const palabras = nombre.split(/\s+/);
  if (!/^\p{L}+(?:\s+\p{L}+)?$/u.test(nombre) || nombre.length > 40 || plano(nombre) === plano(bot)) return null;
  return palabras.length <= 2 && esNombre(nombre) ? nombre : null;
}

/**
 * «Guarda mi cara», «recuerda que soy Ana», «guarda la cara de Beni». Devuelve `null` si no va de eso
 * y `{ nombre: null }` si pide que la guarde sin decir de quién es.
 */
export function pideGuardarCara(frase) {
  const t = plano(frase);
  const verbo = /\b(graba|grabes|grabar|grabarme|grabame|guarda|guardes|guardar|guardarme|guardame|recuerda|recuerdes|recordar|recordarme|recuerdame|memoriza|memorices|memorizar|aprende|aprendas|aprender|aprendete|registra|registres|registrar|reconozcas|quedate con)\b/;
  if (!verbo.test(t) || /\bno\s+(?:me\s+)?(?:grab|guard|recuerd|aprend|memoriz|registr)/.test(t)) return null;
  const limpia = frase.replace(/[¿?¡!.…]+/g, ' ').trim();
  const nombre = limpia.match(/(?:\b(?:soy|me llamo)|\b(?:cara|rostro) de)\s+(\p{L}+(?:\s+\p{Lu}\p{L}+)?)\s*$/iu)?.[1];
  if (nombre && nombre.length <= 40 && esNombre(nombre)) return { nombre };
  return /\b(mi|la|esta) (cara|rostro)\b/.test(t) ? { nombre: null } : null;
}

/**
 * «Esto es mi taza», «este es papá», «soy Ana». `tipo` queda a `null` cuando depende de si hay
 * una cara delante. Exige que suene a nombre, para no aprender «esto es muy divertido».
 */
export function loQueEnsenan(frase) {
  if (/[?¿]/.test(frase)) return null;
  const limpia = frase.trim().replace(/[.!…]+$/, '').trim();
  for (const [patron, tipo] of FORMAS) {
    const nombre = limpia.match(patron)?.[1].trim();
    if (!nombre || nombre.length > 40 || nombre.split(/\s+/).length > 5) continue;
    const propio = /^\p{Lu}/u.test(nombre) || FAMILIA.test(plano(nombre));
    if (tipo === 'soy') return propio && nombre.split(/\s+/).length <= 2 ? { nombre, tipo: 'persona' } : null;
    const conArticulo = /^(mi|mis|tu|su|un|una|el|la|los|las|nuestro|nuestra)\s+\S/i.test(nombre);
    return propio || conArticulo ? { nombre, tipo } : null;
  }
  return null;
}
