// Cada bot es una carpeta: ficha.json (estado actual) y diario.jsonl (todo lo vivido).
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ID = /^[a-z0-9-]{1,40}$/;

export class NoExiste extends Error {}

export function crearAlmacen(raiz) {
  const carpeta = (id) => {
    if (!ID.test(id)) throw new NoExiste('Ese bot no existe.');
    return join(raiz, 'bots', id);
  };
  const colas = new Map();

  async function leer(id) {
    try {
      return JSON.parse(await readFile(join(carpeta(id), 'ficha.json'), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') throw new NoExiste('Ese bot no existe.');
      throw error;
    }
  }

  async function guardar(ficha) {
    const dir = carpeta(ficha.id);
    await mkdir(dir, { recursive: true });
    const temporal = join(dir, 'ficha.tmp');
    await writeFile(temporal, JSON.stringify(ficha, null, 2), 'utf8');
    await rename(temporal, join(dir, 'ficha.json'));
  }

  return {
    leer,
    guardar,

    async listar() {
      let entradas = [];
      try {
        entradas = await readdir(join(raiz, 'bots'), { withFileTypes: true });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const fichas = [];
      for (const e of entradas) {
        if (!e.isDirectory() || !ID.test(e.name)) continue;
        try {
          fichas.push(await leer(e.name));
        } catch (error) {
          console.warn(`No se pudo leer el bot ${e.name}: ${error.message}`);
        }
      }
      return fichas
        .sort((a, b) => a.creado.localeCompare(b.creado))
        .map(({ id, nombre }) => ({ id, nombre }));
    },

    /** Lee, modifica y guarda sin que dos peticiones se pisen. */
    cambiar(id, fn) {
      const turno = (colas.get(id) ?? Promise.resolve()).then(async () => {
        const ficha = await leer(id);
        await fn(ficha);
        await guardar(ficha);
        return ficha;
      });
      colas.set(id, turno.catch(() => {}));
      return turno;
    },

    async diario(id, entrada) {
      const linea = JSON.stringify({ fecha: new Date().toISOString(), ...entrada }) + '\n';
      await appendFile(join(carpeta(id), 'diario.jsonl'), linea, 'utf8');
    },
  };
}
