// Lo que el administrador configura de la IA y vale para todos los bots. Se guarda en datos/ia.json.
import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalido } from './caracter.js';
import { PRECIOS_DE_SERIE, PROVEEDORES } from './cerebro/proveedores.js';

/** Nombres de la biblioteca de Ollama o de Hugging Face: de ningún otro registro se trae nada. */
export const MODELO = /^((hf\.co|huggingface\.co)\/[\w.-]{1,100}\/)?[a-z0-9._-]{1,100}(:[a-z0-9._-]{1,60})?$/i;
/** Cómo llaman los proveedores a los suyos («meta-llama/llama-3.3-70b:free»). */
const DE_FUERA = /^[\w.:\/@-]{1,120}$/;

/**
 * `modelo` es el de este servidor. `charla` dice quién contesta: sin proveedor, el de este servidor.
 * `porBot` lo cambia para un robot («local» obliga a que se quede en casa). Las claves van aparte.
 */
export const DE_SERIE = {
  modelo: '', temperatura: 0.8, recuerdos: 30, instrucciones: '', reglas: [],
  charla: { proveedor: '', modelo: '' }, porBot: {}, precios: {},
};

function eleccion({ proveedor = '', modelo = '' }) {
  if (!proveedor || proveedor === 'local') return { proveedor: String(proveedor), modelo: '' };
  if (!Object.hasOwn(PROVEEDORES, proveedor)) throw new Invalido('Proveedor desconocido.');
  const nombre = String(modelo).trim();
  if (!DE_FUERA.test(nombre)) throw new Invalido(`Escribe qué modelo de ${PROVEEDORES[proveedor].nombre} quieres usar.`);
  return { proveedor, modelo: nombre };
}

function numero(valor, min, max, que) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < min || n > max) throw new Invalido(`${que} tiene que estar entre ${min} y ${max}.`);
  return n;
}

function validar(cambios, antes) {
  const despues = { ...antes };
  if (cambios.modelo !== undefined) {
    const modelo = String(cambios.modelo).trim();
    if (modelo && !MODELO.test(modelo)) throw new Invalido('Ese nombre de modelo no vale.');
    despues.modelo = modelo;
  }
  if (cambios.temperatura !== undefined) despues.temperatura = numero(cambios.temperatura, 0, 1.5, 'La creatividad');
  if (cambios.recuerdos !== undefined) despues.recuerdos = Math.round(numero(cambios.recuerdos, 0, 100, 'El número de recuerdos'));
  if (cambios.instrucciones !== undefined) despues.instrucciones = String(cambios.instrucciones).trim().slice(0, 4000);
  if (cambios.reglas !== undefined) {
    const lineas = Array.isArray(cambios.reglas) ? cambios.reglas : String(cambios.reglas).split('\n');
    despues.reglas = lineas.map((r) => String(r).trim().slice(0, 200)).filter(Boolean).slice(0, 20);
  }
  if (cambios.charla !== undefined) despues.charla = eleccion(cambios.charla ?? {});
  if (cambios.porBot !== undefined) {
    despues.porBot = Object.fromEntries(Object.entries(cambios.porBot)
      .filter(([, v]) => v?.proveedor).map(([id, v]) => [id, eleccion(v)]));
  }
  if (cambios.precios !== undefined) {
    despues.precios = Object.fromEntries(Object.entries(cambios.precios).filter(([, v]) => v).map(([clave, v]) => [
      clave.slice(0, 140),
      { entrada: numero(v.entrada, 0, 10_000, 'El precio'), salida: numero(v.salida, 0, 10_000, 'El precio') },
    ]));
  }
  return despues;
}

export function crearAjustesIa(raiz) {
  const archivo = join(raiz, 'ia.json');
  let actuales = DE_SERIE;
  try {
    actuales = validar(JSON.parse(readFileSync(archivo, 'utf8')), DE_SERIE);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`No se pudo leer ia.json: ${error.message}`);
  }
  async function guardar(cambios) {
    actuales = validar(cambios, actuales);
    await mkdir(raiz, { recursive: true });
    await writeFile(`${archivo}.tmp`, JSON.stringify(actuales, null, 2), 'utf8');
    await rename(`${archivo}.tmp`, archivo);
    return actuales;
  }

  return {
    actuales: () => actuales,
    guardar,
    /** El de fuera que le toca contestar por este robot, o null si contesta el de este servidor. */
    eleccion(bot) {
      const suya = actuales.porBot[bot] ?? actuales.charla;
      return suya.proveedor && suya.proveedor !== 'local' ? suya : null;
    },
    /** Los de serie, con lo que haya corregido el administrador. */
    precios: () => ({ ...PRECIOS_DE_SERIE, ...actuales.precios }),
  };
}
