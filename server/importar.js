// Traer un bot entrenado en otra Juguetería: los archivos de su carpeta datos/bots/<id>/.
import { completar, Invalido, nuevaFicha } from './caracter.js';

const ID = /^[a-z0-9-]{1,40}$/;
const clase = (v) => (Array.isArray(v) ? 'lista' : v === null ? 'nada' : typeof v);

function leerJson(texto, archivo) {
  try {
    return JSON.parse(texto);
  } catch {
    throw new Invalido(`${archivo} no es un JSON válido.`);
  }
}

function lista(archivos, nombre) {
  if (archivos[nombre] === undefined) return undefined;
  const valor = leerJson(archivos[nombre], nombre);
  if (!Array.isArray(valor)) throw new Invalido(`${nombre} no tiene lo que se esperaba.`);
  return valor;
}

/** Comprueba lo que llega y devuelve la ficha y lo que la acompaña. Los usuarios no se traen: se asignan aquí. */
export function leerBot(archivos = {}) {
  if (typeof archivos['ficha.json'] !== 'string') throw new Invalido('Falta ficha.json.');
  const original = leerJson(archivos['ficha.json'], 'ficha.json');
  if (clase(original) !== 'object' || !ID.test(original.id ?? '')) throw new Invalido('ficha.json no es la ficha de un bot.');
  // Lo que le falte se rellena como en un bot nuevo; lo que no sea del mismo tipo, no entra.
  const molde = nuevaFicha({ nombre: original.nombre });
  delete molde.diseno;
  for (const [campo, valor] of Object.entries(molde)) {
    if (campo in original && clase(original[campo]) !== clase(valor)) throw new Invalido(`En ficha.json, «${campo}» no tiene lo que se esperaba.`);
  }
  const { usuarios: _, ...suya } = original;
  const ficha = completar({ ...molde, ...suya });
  const diario = String(archivos['diario.jsonl'] ?? '').split('\n').filter((linea) => {
    try {
      return clase(JSON.parse(linea)) === 'object';
    } catch {
      return false;
    }
  });
  return { ficha, biblioteca: lista(archivos, 'biblioteca.json'), muestras: lista(archivos, 'vista.json'), diario };
}
