// Cada bot es una carpeta: ficha.json (estado actual) y diario.jsonl (todo lo vivido).
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { completar } from './caracter.js';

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
      return completar(JSON.parse(await readFile(join(carpeta(id), 'ficha.json'), 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') throw new NoExiste('Ese bot no existe.');
      throw error;
    }
  }

  async function escribir(id, archivo, valor) {
    const dir = carpeta(id);
    await mkdir(dir, { recursive: true });
    const temporal = join(dir, `${archivo}.tmp`);
    await writeFile(temporal, JSON.stringify(valor, null, 2), 'utf8');
    await rename(temporal, join(dir, archivo));
  }

  const guardar = (ficha) => escribir(ficha.id, 'ficha.json', ficha);

  /** Lo voluminoso (textos, rasgos de las fotos) va aparte para no cargar la ficha. */
  async function aparte(id, archivo) {
    try {
      return JSON.parse(await readFile(join(carpeta(id), archivo), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  return {
    leer,
    guardar,
    biblioteca: (id) => aparte(id, 'biblioteca.json'),
    muestras: (id) => aparte(id, 'vista.json'),
    guardarMuestras: (id, muestras) => escribir(id, 'vista.json', muestras),
    sesiones: (id) => aparte(id, 'sesiones.json'),
    guardarSesiones: (id, sesiones) => escribir(id, 'sesiones.json', sesiones),
    guardarBiblioteca: (id, documentos) => escribir(id, 'biblioteca.json', documentos),

    /** Todos, o solo los que se han asignado a un correo. */
    async listar(correo) {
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
        .filter((f) => !correo || f.usuarios?.includes(correo))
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

    /** Las últimas entradas de su diario, de la más antigua a la más reciente. */
    async leerDiario(id, max = 500) {
      let texto = '';
      try {
        texto = await readFile(join(carpeta(id), 'diario.jsonl'), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return texto.split('\n').filter(Boolean).slice(-max).flatMap((linea) => {
        try {
          return [JSON.parse(linea)];
        } catch {
          return []; // una línea a medias no tumba el resto
        }
      });
    },

    /** Para un bot traído de fuera: sus líneas tal cual. */
    async guardarDiario(id, lineas) {
      await mkdir(carpeta(id), { recursive: true });
      await writeFile(join(carpeta(id), 'diario.jsonl'), lineas.map((l) => `${l}\n`).join(''), 'utf8');
    },

    async diario(id, entrada) {
      const linea = JSON.stringify({ fecha: new Date().toISOString(), ...entrada }) + '\n';
      await appendFile(join(carpeta(id), 'diario.jsonl'), linea, 'utf8');
    },
  };
}
