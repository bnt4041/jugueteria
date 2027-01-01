// Las claves de los proveedores de IA. Se guardan en datos/claves.json, que solo lee el portal,
// y al navegador nunca vuelven: solo si están puestas y en qué acaban.
import { readFileSync } from 'node:fs';
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalido } from './caracter.js';
import { PROVEEDORES } from './cerebro/proveedores.js';

export function crearClaves(raiz) {
  const archivo = join(raiz, 'claves.json');
  let actuales = {};
  try {
    actuales = JSON.parse(readFileSync(archivo, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`No se pudo leer claves.json: ${error.message}`);
  }

  const acceso = (proveedor) => {
    const de = PROVEEDORES[proveedor];
    const suyo = actuales[proveedor] ?? {};
    const url = de?.url ?? suyo.url;
    // Un servidor propio puede no pedir clave.
    return de && url && (suyo.clave || de.sinClave) ? { clave: suyo.clave ?? '', url } : null;
  };

  return {
    /** Con qué y dónde llamarle, o null si falta algo. */
    acceso,
    /** Lo que se puede enseñar. */
    estado: () => Object.entries(PROVEEDORES).map(([id, de]) => ({
      id,
      nombre: de.nombre,
      donde: de.donde,
      pideUrl: !de.url,
      url: de.url ? undefined : (actuales[id]?.url ?? ''),
      final: actuales[id]?.clave ? actuales[id].clave.slice(-4) : null,
      listo: Boolean(acceso(id)),
    })),
    async guardar(proveedor, { clave, url, quitar }) {
      const de = Object.hasOwn(PROVEEDORES, proveedor) && PROVEEDORES[proveedor];
      if (!de) throw new Invalido('Proveedor desconocido.');
      const nuevas = { ...actuales };
      if (quitar) delete nuevas[proveedor];
      else {
        const suyo = { ...nuevas[proveedor] };
        const limpia = String(clave ?? '').trim();
        if (limpia) {
          if (!/^[\x21-\x7e]{8,400}$/.test(limpia)) throw new Invalido('Esa clave no parece una clave.');
          suyo.clave = limpia;
        }
        if (!de.url && url !== undefined) {
          const direccion = String(url).trim().replace(/\/+$/, '');
          if (!/^https?:\/\/[^\s]{3,300}$/.test(direccion)) throw new Invalido('La dirección tiene que empezar por http:// o https://.');
          // Una clave guardada no se manda a una dirección nueva sin volver a escribirla.
          if (suyo.url && suyo.url !== direccion && !limpia) delete suyo.clave;
          suyo.url = direccion;
        }
        nuevas[proveedor] = suyo;
      }
      await mkdir(raiz, { recursive: true });
      await writeFile(`${archivo}.tmp`, JSON.stringify(nuevas, null, 2), { encoding: 'utf8', mode: 0o600 });
      await chmod(`${archivo}.tmp`, 0o600);
      await rename(`${archivo}.tmp`, archivo);
      actuales = nuevas;
    },
  };
}
