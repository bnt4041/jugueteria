// Lo que le han enseñado a hacer cuando le dicen algo: de unas palabras a un movimiento.
import { plano } from './cuerpo.js';

export const ENSENABLES = ['ir_punto', 'ir_puerta', 'ir_ventana', 'ir_base', 'ir_pelota', 'jugar_pelota', 'pasear', 'ninguna'];

/** Palabras que no dicen adónde ni qué: «pero muévete y ponte debajo de la mesa» es «debajo mesa». */
const RELLENO = new Set(('a al el la los las un una unos unas de del y o que por favor porfa pero ahora ya venga anda oye vale '
  + 'tambien hacia hasta en te me mi tu lo se ve vete ven muevete mueve ponte pon vuelve acercate vaya quiero puedes').split(' '));
const VERBO = /\b(ve|vete|ven|muevete|mueve|ponte|pon|vuelve|acercate|vaya)\b/;

const palabras = (frase) => plano(frase).match(/[a-z0-9]+/g) ?? [];
export const frasear = (frase) => palabras(frase).join(' ');

export function claves(frase, nombre = '') {
  const suyo = plano(nombre);
  return [...new Set(palabras(frase).filter((p) => !RELLENO.has(p) && p !== suyo))].sort();
}

/**
 * La orden enseñada que corresponde a lo que oye, o `null`. Vale la frase tal cual o, si es un
 * mandato, que contenga todas sus palabras clave; gana la más concreta.
 */
export function buscarOrden(ordenes, frase, nombre) {
  const dicha = frasear(frase);
  const igual = ordenes.find((o) => frasear(o.frase) === dicha);
  if (igual) return igual;
  const oidas = claves(frase, nombre);
  const manda = VERBO.test(plano(frase));
  return ordenes
    .map((orden) => ({ orden, suyas: claves(orden.frase, nombre) }))
    .filter(({ suyas }) => suyas.length && suyas.every((p) => oidas.includes(p))
      && suyas.includes('no') === oidas.includes('no') && (manda || oidas.length === suyas.length))
    .sort((a, b) => b.suyas.length - a.suyas.length)[0]?.orden ?? null;
}

/** Le piden ir a algún sitio: si no sabe cuál es, se le puede enseñar. */
export function pideUnSitio(frase) {
  const t = plano(frase);
  return VERBO.test(t) && /\b(a|al|hacia|hasta|debajo|encima|detras|delante|junto|cerca|entre|bajo|aqui|alli|ahi)\b/.test(t)
    && !/\bvuelve a \w+(ar|er|ir)(me|te|se|nos)?(lo|la|los|las)?\b/.test(t); // «vuelve a contármelo»
}
