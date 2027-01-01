// Quién está usando la Juguetería cuando delante hay un inicio de sesión (oauth2-proxy con Google).
// El correo llega en la cabecera X-Forwarded-Email: solo vale si al portal no se puede llegar sin pasar por él.
// El administrador lo hace todo; los demás solo ven los bots que se les asignen y no crean ninguno.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalido } from './caracter.js';

export class Prohibido extends Error {}

const CORREO = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const limpiar = (correo) => String(correo ?? '').trim().toLowerCase();

/** Lista de correos a partir de un texto («a@x.es, b@y.es») o de una lista. */
export function correos(valor) {
  const lista = (Array.isArray(valor) ? valor : String(valor ?? '').split(/[\s,;]+/)).map(limpiar).filter(Boolean);
  const malo = lista.find((c) => !CORREO.test(c) || c.length > 120);
  if (malo) throw new Invalido(`«${malo.slice(0, 120)}» no es un correo.`);
  if (lista.length > 50) throw new Invalido('Demasiados usuarios para un bot.');
  return [...new Set(lista)];
}

/** Sin administradores configurados no hay usuarios: todo funciona como en el PC. */
export function crearUsuarios(raiz, admin) {
  const admins = new Set(limpiar(admin).split(/[\s,;]+/).filter(Boolean));
  const archivo = join(raiz, 'usuarios.json');
  let conocidos;
  let cola = Promise.resolve();

  async function leer() {
    if (conocidos) return conocidos;
    try {
      conocidos = JSON.parse(await readFile(archivo, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      conocidos = [];
    }
    return conocidos;
  }

  return {
    activo: admins.size > 0,
    /** Quién pide. Apunta a los que entran por primera vez. */
    async quien(req) {
      if (!admins.size) return { admin: true };
      const correo = limpiar(req.headers['x-forwarded-email']);
      if (!CORREO.test(correo)) throw new Prohibido('Falta iniciar sesión.');
      cola = cola.catch(() => {}).then(async () => {
        const lista = await leer();
        const ahora = new Date();
        let suyo = lista.find((u) => u.correo === correo);
        // La última vez se apunta como mucho cada cinco minutos: no hace falta reescribir en cada petición.
        if (suyo?.ultima && ahora - new Date(suyo.ultima) < 300_000) return;
        if (!suyo) {
          lista.push(suyo = { correo, desde: ahora.toISOString() });
          console.log(`Usuario nuevo: ${correo}`);
        }
        suyo.ultima = ahora.toISOString();
        await mkdir(raiz, { recursive: true });
        await writeFile(`${archivo}.tmp`, JSON.stringify(lista, null, 2), 'utf8');
        await rename(`${archivo}.tmp`, archivo);
      });
      await cola;
      return { correo, admin: admins.has(correo) };
    },
    /** Todos los que han entrado alguna vez, con quién administra. */
    async personas() {
      return (await leer()).map((u) => ({ ...u, admin: admins.has(u.correo) }));
    },
    async registrados() {
      return (await leer()).map((u) => u.correo).filter((c) => !admins.has(c));
    },
  };
}
