// Cuánta IA gasta cada robot y cada persona. Una línea por llamada a un modelo, en datos/uso.jsonl.
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Quién está pidiendo y sobre qué robot, sin tener que pasarlo de función en función. */
export const pidiendo = new AsyncLocalStorage();

const entero = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);

/** Dólares, con los precios por millón de fichas (tokens). null si no se sabe el precio. */
export function costeDe(e, precios) {
  if (e.proveedor === 'local') return 0;
  if (Number.isFinite(e.coste)) return e.coste; // lo que ha dicho el propio proveedor
  const precio = precios[`${e.proveedor}:${e.modelo}`];
  return precio ? (e.entrada * precio.entrada + e.salida * precio.salida) / 1e6 : null;
}

export function crearUso(raiz) {
  const archivo = join(raiz, 'uso.jsonl');
  let cola = Promise.resolve();

  /** Solo cuentas, nunca lo que se dijo. */
  function apuntar({ proveedor, modelo, tipo, entrada, salida, coste, ms, bot }) {
    // Fuera de una petición (al arrancar) no se cuenta: no es de nadie.
    const quien = pidiendo.getStore();
    if (!quien) return cola;
    const linea = JSON.stringify({
      fecha: new Date().toISOString(), bot: bot ?? quien.bot, usuario: quien.usuario, proveedor, modelo, tipo,
      entrada: entero(entrada), salida: entero(salida), coste: Number.isFinite(coste) ? coste : undefined, ms: entero(ms),
    });
    cola = cola.then(async () => {
      await mkdir(raiz, { recursive: true });
      await appendFile(archivo, `${linea}\n`, 'utf8');
    }).catch((error) => console.warn(`No se pudo apuntar el consumo: ${error.message}`));
    return cola;
  }

  async function leer() {
    await cola;
    let texto = '';
    try {
      texto = await readFile(archivo, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return texto.split('\n').flatMap((linea) => {
      try {
        return linea ? [JSON.parse(linea)] : [];
      } catch {
        return []; // una línea a medias no estropea la cuenta
      }
    });
  }

  /**
   * Un mes («2026-12») sumado por robot, persona y modelo, con lo que ha costado, y los meses que hay.
   * `sinPrecio` cuenta las llamadas cuyo coste no se sabe.
   */
  async function mes(cual, precios) {
    const todo = await leer();
    const meses = [...new Set(todo.map((e) => e.fecha.slice(0, 7)))].sort().reverse();
    const elegido = cual ?? meses[0] ?? new Date().toISOString().slice(0, 7);
    const filas = new Map();
    for (const e of todo.filter((x) => x.fecha.startsWith(elegido))) {
      const clave = JSON.stringify([e.bot, e.usuario, e.proveedor, e.modelo]);
      let fila = filas.get(clave);
      if (!fila) {
        filas.set(clave, fila = { bot: e.bot, usuario: e.usuario, proveedor: e.proveedor, modelo: e.modelo, respuestas: 0, llamadas: 0, entrada: 0, salida: 0, coste: 0, sinPrecio: 0 });
      }
      const coste = costeDe(e, precios);
      fila.llamadas += 1;
      if (e.tipo === 'respuesta') fila.respuestas += 1;
      fila.entrada += e.entrada;
      fila.salida += e.salida;
      if (coste === null) fila.sinPrecio += 1;
      else fila.coste += coste;
    }
    return { mes: elegido, meses, filas: [...filas.values()] };
  }

  return { apuntar, mes };
}
