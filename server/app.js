// Servidor local: API de fichas y la web. Sin dependencias.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { crearAlmacen, NoExiste } from './almacen.js';
import * as c from './caracter.js';
import { accionesPosibles, COMPONENTES, percibir, SUCESOS } from './cuerpo.js';

const WEB = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
};
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

async function cuerpoJson(req) {
  let crudo = '';
  for await (const trozo of req) {
    crudo += trozo;
    if (crudo.length > 20_000) throw new c.Invalido('Petición demasiado grande.');
  }
  try {
    return JSON.parse(crudo || '{}') ?? {};
  } catch {
    throw new c.Invalido('JSON no válido.');
  }
}

export function crearApp({ datos, cerebro }) {
  const almacen = crearAlmacen(datos);

  /** Un turno completo: lo que entra, lo que contesta el bot y lo que cree haber aprendido. */
  async function turno(ficha, entrada, origen) {
    const acciones = accionesPosibles(ficha.cuerpo);
    const r = await cerebro.responder({ ficha, entrada, acciones });
    c.anotar(ficha, { quien: entrada.tipo === 'suceso' ? 'mundo' : 'persona', texto: entrada.texto, origen });
    c.anotar(ficha, {
      quien: 'bot', texto: r.texto, emocion: r.emocion, accion: r.accion, rasgo: r.rasgo,
      sinVoz: !ficha.cuerpo.altavoz, aviso: r.aviso, origen,
    });
    if (r.aprendizaje) {
      const rasgo = r.rasgoAprendido;
      c.proponer(ficha, { recuerdo: r.aprendizaje, rasgo, delta: rasgo ? (origen === 'ensayo' ? 1 : 2) : undefined, origen });
    }
    await almacen.diario(ficha.id, { origen, entrada: entrada.texto, respuesta: r.texto, accion: r.accion, cerebro: r.cerebro });
  }

  const acciones = {
    hablar: async (ficha, d) => turno(ficha, { tipo: 'charla', texto: c.texto(d.texto, 500, 'el mensaje') }, 'vivido'),
    suceso: async (ficha, d) => {
      if (!Object.hasOwn(SUCESOS, d.suceso)) throw new c.Invalido('Suceso desconocido.');
      const p = percibir(ficha.cuerpo, d.suceso);
      if (p.percibe) return turno(ficha, { tipo: 'suceso', suceso: d.suceso, texto: p.texto }, 'ensayo');
      c.anotar(ficha, { quien: 'mundo', texto: `${SUCESOS[d.suceso]}, pero no se entera: ${p.texto}`, origen: 'ensayo' });
    },
    valorar: async (ficha, d) => {
      c.valorar(ficha, d.mensaje, d.signo, d.correccion);
      await almacen.diario(ficha.id, { valoracion: d.signo, mensaje: d.mensaje, correccion: d.correccion });
    },
    ensenar: async (ficha, d) => {
      c.recordar(ficha, d.texto);
      await almacen.diario(ficha.id, { ensenanza: d.texto });
    },
    pendiente: async (ficha, d) => c.resolver(ficha, d.id, d.aprobar === true),
    deshacer: async (ficha, d) => c.deshacer(ficha, d.id),
    olvidar: async (ficha, d) => c.olvidar(ficha, d.id),
  };

  async function api(req, ruta) {
    const [recurso, id, accion, sobra] = ruta.split('/').slice(2);
    const get = req.method === 'GET';
    if (sobra !== undefined) throw new NoExiste('No existe.');
    if (!get && !req.headers['content-type']?.startsWith('application/json')) {
      throw new c.Invalido('Se esperaba JSON.');
    }

    if (recurso === 'estado' && get && !id) {
      return { cerebro: await cerebro.estado(), rasgos: c.RASGOS, componentes: COMPONENTES, sucesos: SUCESOS, formas: c.FORMAS, margen: c.MARGEN };
    }
    if (recurso === 'bots' && !id) {
      if (get) return almacen.listar();
      if (req.method === 'POST') {
        const ficha = c.nuevaFicha(await cuerpoJson(req));
        await almacen.guardar(ficha);
        return ficha;
      }
    }
    if (recurso === 'bots' && id && !accion) {
      if (get) return almacen.leer(id);
      if (req.method === 'PUT') {
        const datosNuevos = await cuerpoJson(req);
        return almacen.cambiar(id, (f) => c.editarFicha(f, datosNuevos));
      }
    }
    if (recurso === 'bots' && id && req.method === 'POST' && Object.hasOwn(acciones, accion)) {
      const d = await cuerpoJson(req);
      return almacen.cambiar(id, (f) => acciones[accion](f, d));
    }
    throw new NoExiste('No existe.');
  }

  return createServer(async (req, res) => {
    const enviar = (estado, tipo, contenido) => {
      res.writeHead(estado, {
        'content-type': `${tipo}; charset=utf-8`,
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'",
        'x-content-type-options': 'nosniff',
      });
      res.end(contenido);
    };
    const json = (estado, valor) => enviar(estado, 'application/json', JSON.stringify(valor));

    try {
      // Evita que otra web abierta en el navegador hable con los bots (DNS rebinding).
      if (!LOCAL.test(req.headers.host ?? '')) return json(403, { error: 'Solo acceso local.' });
      const ruta = new URL(req.url, 'http://localhost').pathname;
      if (ruta.startsWith('/api/')) return json(200, await api(req, ruta));
      if (req.method === 'GET' && Object.hasOwn(WEB, ruta)) {
        const [archivo, tipo] = WEB[ruta];
        return enviar(200, tipo, await readFile(new URL(`../web/${archivo}`, import.meta.url)));
      }
      json(404, { error: 'No existe.' });
    } catch (error) {
      if (error instanceof c.Invalido) return json(400, { error: error.message });
      if (error instanceof NoExiste) return json(404, { error: error.message });
      console.error(error);
      json(500, { error: 'Algo ha fallado en el servidor.' });
    }
  });
}
