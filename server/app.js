// Servidor local: API de fichas y la web. Sin dependencias.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { crearAlmacen, NoExiste } from './almacen.js';
import * as c from './caracter.js';
import { buscar } from './biblioteca.js';
import { crearInternet, temaBuscado } from './internet.js';
import { crearVoz, SinVoz } from './voz.js';
import { accionesPosibles, COMPONENTES, percibir, pideMoverse, SUCESOS } from './cuerpo.js';

const WEB = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
};
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

async function cuerpoCrudo(req, max) {
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > max) throw new c.Invalido('Es demasiado grande.');
    trozos.push(trozo);
  }
  return Buffer.concat(trozos);
}

async function cuerpoJson(req, max = 20_000) {
  const crudo = (await cuerpoCrudo(req, max)).toString('utf8');
  try {
    return JSON.parse(crudo || '{}') ?? {};
  } catch {
    throw new c.Invalido('JSON no válido.');
  }
}

export function crearApp({ datos, cerebro, internet = crearInternet(), voz = crearVoz() }) {
  const almacen = crearAlmacen(datos);

  /** Un turno completo: lo que entra, lo que contesta el bot y lo que cree haber aprendido. */
  async function turno(ficha, entrada, origen) {
    const puedeMoverse = entrada.tipo === 'suceso' || pideMoverse(entrada.texto);
    const acciones = puedeMoverse ? accionesPosibles(ficha.cuerpo) : ['ninguna'];

    // Lo que puede consultar: sus documentos y, si tiene internet y se lo piden, Wikipedia.
    const tema = entrada.tipo === 'charla' ? temaBuscado(entrada.texto) : null;
    let hallazgo;
    let nota;
    let sinRed;
    if (tema && !ficha.cuerpo.internet) nota = 'Te piden buscar algo, pero no tienes acceso a internet.';
    else if (tema) {
      try {
        hallazgo = await internet.wikipedia(tema);
      } catch (error) {
        console.warn(`Wikipedia: ${error.message}`);
        sinRed = 'No he podido consultar Wikipedia.';
      }
    }
    const consulta = entrada.tipo === 'charla' ? buscar(await almacen.biblioteca(ficha.id), entrada.texto) : [];
    if (hallazgo) consulta.unshift({ titulo: `Wikipedia: ${hallazgo.titulo}`, texto: hallazgo.texto.slice(0, 1500) });

    const r = await cerebro.responder({ ficha, entrada, acciones, consulta, nota });
    const fuentes = [...new Set(consulta.map((x) => x.titulo))];
    c.anotar(ficha, { quien: entrada.tipo === 'suceso' ? 'mundo' : 'persona', texto: entrada.texto, origen });
    c.anotar(ficha, {
      quien: 'bot', texto: r.texto, emocion: r.emocion, accion: r.accion, rasgo: r.rasgo,
      sinVoz: !ficha.cuerpo.altavoz, aviso: r.aviso ?? sinRed, fuentes, origen,
    });
    if (hallazgo) {
      const documento = { titulo: `Wikipedia: ${hallazgo.titulo}`, texto: hallazgo.texto, fuente: hallazgo.fuente };
      c.proponer(ficha, { documento, origen });
    }
    if (r.aprendizaje) {
      const rasgo = r.rasgoAprendido;
      c.proponer(ficha, { recuerdo: r.aprendizaje, rasgo, delta: rasgo ? (origen === 'ensayo' ? 1 : 2) : undefined, origen });
    }
    await almacen.diario(ficha.id, { origen, entrada: entrada.texto, respuesta: r.texto, accion: r.accion, cerebro: r.cerebro });
  }

  async function archivar(ficha, datosDoc) {
    const documento = c.catalogar(ficha, datosDoc);
    await almacen.guardarBiblioteca(ficha.id, [...(await almacen.biblioteca(ficha.id)), documento]);
    await almacen.diario(ficha.id, { documento: documento.titulo, fuente: documento.fuente });
  }

  const acciones = {
    documento: async (ficha, d) => archivar(ficha, { titulo: d.titulo, texto: d.texto }),
    pagina: async (ficha, d) => archivar(ficha, await internet.leerPagina(c.texto(d.url, 500, 'la dirección'))),
    'borrar-documento': async (ficha, d) => {
      ficha.documentos = ficha.documentos.filter((x) => x.id !== d.id);
      await almacen.guardarBiblioteca(ficha.id, (await almacen.biblioteca(ficha.id)).filter((x) => x.id !== d.id));
    },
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
    pendiente: async (ficha, d) => {
      const documento = c.resolver(ficha, d.id, d.aprobar === true);
      if (documento) await archivar(ficha, documento);
    },
    deshacer: async (ficha, d) => c.deshacer(ficha, d.id),
    olvidar: async (ficha, d) => c.olvidar(ficha, d.id),
  };

  async function api(req, ruta) {
    const [recurso, id, accion, sobra] = ruta.split('/').slice(2);
    const get = req.method === 'GET';
    if (sobra !== undefined) throw new NoExiste('No existe.');
    // Tipos que obligan al navegador a pedir permiso antes de cruzar desde otra web.
    const esperado = recurso === 'oir' ? 'audio/' : 'application/json';
    if (!get && !req.headers['content-type']?.startsWith(esperado)) {
      throw new c.Invalido('Tipo de contenido no válido.');
    }

    if (recurso === 'oir' && req.method === 'POST' && !id) {
      return { texto: await voz.transcribir(await cuerpoCrudo(req, 5_000_000)) };
    }
    if (recurso === 'bots' && accion === 'decir' && req.method === 'POST') {
      const { mensaje } = await cuerpoJson(req);
      const ficha = await almacen.leer(id);
      const dicho = ficha.charla.find((m) => m.id === mensaje && m.quien === 'bot');
      if (!dicho) throw new NoExiste('Esa respuesta ya no está.');
      return { audio: await voz.decir(dicho.texto, ficha.voz.hablante) };
    }
    if (recurso === 'estado' && get && !id) {
      return { voz: await voz.estado(), cerebro: await cerebro.estado(), rasgos: c.RASGOS, componentes: COMPONENTES, sucesos: SUCESOS, formas: c.FORMAS, margen: c.MARGEN };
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
      const d = await cuerpoJson(req, accion === 'documento' ? 1_500_000 : 20_000);
      return almacen.cambiar(id, (f) => acciones[accion](f, d));
    }
    throw new NoExiste('No existe.');
  }

  return createServer(async (req, res) => {
    const enviar = (estado, tipo, contenido) => {
      res.writeHead(estado, {
        'content-type': tipo.startsWith('audio/') ? tipo : `${tipo}; charset=utf-8`,
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:",
        'x-content-type-options': 'nosniff',
      });
      res.end(contenido);
    };
    const json = (estado, valor) => enviar(estado, 'application/json', JSON.stringify(valor));

    try {
      // Evita que otra web abierta en el navegador hable con los bots (DNS rebinding).
      if (!LOCAL.test(req.headers.host ?? '')) return json(403, { error: 'Solo acceso local.' });
      const ruta = new URL(req.url, 'http://localhost').pathname;
      if (ruta.startsWith('/api/')) {
        const resultado = await api(req, ruta);
        return resultado.audio ? enviar(200, 'audio/wav', resultado.audio) : json(200, resultado);
      }
      if (req.method === 'GET' && Object.hasOwn(WEB, ruta)) {
        const [archivo, tipo] = WEB[ruta];
        return enviar(200, tipo, await readFile(new URL(`../web/${archivo}`, import.meta.url)));
      }
      json(404, { error: 'No existe.' });
    } catch (error) {
      if (error instanceof c.Invalido) return json(400, { error: error.message });
      if (error instanceof NoExiste) return json(404, { error: error.message });
      if (error instanceof SinVoz) return json(503, { error: error.message });
      console.error(error);
      json(500, { error: 'Algo ha fallado en el servidor.' });
    }
  });
}
