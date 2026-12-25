// Servidor local: API de fichas y la web. Sin dependencias.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { crearAlmacen, NoExiste } from './almacen.js';
import * as c from './caracter.js';
import { buscar } from './biblioteca.js';
import { crearInternet, temaBuscado } from './internet.js';
import { crearVoz, SinVoz } from './voz.js';
import { porFrases } from './frases.js';
import { ESCENARIOS } from '../web/simulador.js';
import { accionesPosibles, COMPONENTES, contarPractica, loQuePiden, percibir, pideMoverse, SUCESOS } from './cuerpo.js';

const WEB = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
  '/simulador.js': ['simulador.js', 'text/javascript'],
  '/escena.js': ['escena.js', 'text/javascript'],
  '/aula-virtual.js': ['aula-virtual.js', 'text/javascript'],
  '/entrenador.js': ['entrenador.js', 'text/javascript'],
};
/** Del cuerpo diseñado solo se sirven el visor y las piezas. */
const CUERPO = /^\/cuerpos\/([a-z0-9-]+)\/(visor\.html|visor\.js|visor-datos\.js|cableado\.svg|stl\/[a-z_]+\.stl)$/;
const TIPOS = { html: 'text/html', js: 'text/javascript', svg: 'image/svg+xml', stl: 'model/stl' };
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

const cabeceras = (tipo) => ({
  'content-type': tipo.startsWith('audio/') ? tipo : `${tipo}; charset=utf-8`,
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:",
  'x-content-type-options': 'nosniff',
});

/** Respuesta a trozos: cada frase en cuanto se sabe, con su audio si se pide, y al final la ficha. */
function enVivo(res, voz) {
  let cola = Promise.resolve();
  const escribir = (valor) => {
    if (res.writableEnded) return;
    if (!res.headersSent) res.writeHead(200, cabeceras('application/x-ndjson'));
    res.write(`${JSON.stringify(valor)}\n`);
  };
  return {
    // Se sintetiza mientras el modelo sigue escribiendo, pero de una en una y en orden.
    frase(frase, hablante) {
      cola = cola.then(async () => {
        if (hablante === undefined) return escribir({ frase });
        try {
          escribir({ frase, audio: (await voz.decir(frase, hablante)).toString('base64') });
        } catch (error) {
          escribir({ frase, aviso: error.message });
        }
      });
    },
    async terminar(fin) {
      await cola;
      escribir({ fin });
      res.end();
    },
    fallar(error) {
      escribir({ error });
      res.end();
    },
  };
}

export function crearApp({ datos, cerebro, internet = crearInternet(), voz = crearVoz() }) {
  const almacen = crearAlmacen(datos);

  /** Un turno completo: lo que entra, lo que contesta el bot y lo que cree haber aprendido. */
  async function turno(ficha, entrada, origen, { conVoz, vivo } = {}) {
    const puedeMoverse = (entrada.tipo === 'suceso' && entrada.suceso !== 'practica') || pideMoverse(entrada.texto);
    const pedido = entrada.tipo === 'charla' && ficha.cuerpo.ruedas ? loQuePiden(entrada.texto) : null;
    const acciones = pedido ? ['ninguna', pedido] : puedeMoverse ? accionesPosibles(ficha.cuerpo) : ['ninguna'];

    // Lo que puede consultar: sus documentos y, si tiene internet y se lo piden, Wikipedia.
    // «Busca la pelota» es una orden, no una consulta.
    const tema = entrada.tipo === 'charla' && !pedido ? temaBuscado(entrada.texto) : null;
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

    const hablante = conVoz === true && ficha.cuerpo.altavoz ? ficha.voz.hablante : undefined;
    const frases = vivo && porFrases((frase) => vivo.frase(frase, hablante));
    const r = await cerebro.responder({ ficha, entrada, acciones, consulta, nota, alTexto: frases?.avanzar });
    frases?.terminar(r.texto);
    if (pedido) r.accion = pedido;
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
    hablar: async (ficha, d, vivo) => turno(ficha, { tipo: 'charla', texto: c.texto(d.texto, 500, 'el mensaje') }, 'vivido', { conVoz: d.voz, vivo }),
    suceso: async (ficha, d, vivo) => {
      if (!Object.hasOwn(SUCESOS, d.suceso)) throw new c.Invalido('Suceso desconocido.');
      const p = percibir(ficha.cuerpo, d.suceso);
      if (p.percibe) return turno(ficha, { tipo: 'suceso', suceso: d.suceso, texto: p.texto }, 'ensayo', { conVoz: d.voz, vivo });
      c.anotar(ficha, { quien: 'mundo', texto: `${SUCESOS[d.suceso]}, pero no se entera: ${p.texto}`, origen: 'ensayo' });
    },
    practica: async (ficha, d, vivo) => {
      if (!Object.hasOwn(ESCENARIOS, d.escenario)) throw new c.Invalido('Escenario desconocido.');
      const entrada = { tipo: 'suceso', suceso: 'practica', texto: contarPractica(d), bien: d.llego === true && !d.choques };
      return turno(ficha, entrada, 'ensayo', { conVoz: d.voz, vivo });
    },
    movimiento: async (ficha, d) => {
      c.moverse(ficha, d);
      await almacen.diario(ficha.id, { movimiento: d.escenario, olvidado: d.olvidar === true, limpio: ficha.movimiento[d.escenario]?.limpio });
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

  async function api(req, ruta, vivo) {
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
    if (recurso === 'estado' && get && !id) {
      return { voz: await voz.estado(), cerebro: await cerebro.estado(), rasgos: c.RASGOS, componentes: COMPONENTES, sucesos: SUCESOS, formas: c.FORMAS, disenos: c.DISENOS, margen: c.MARGEN };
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
      return almacen.cambiar(id, (f) => acciones[accion](f, d, vivo));
    }
    throw new NoExiste('No existe.');
  }

  return createServer(async (req, res) => {
    const enviar = (estado, tipo, contenido) => {
      res.writeHead(estado, cabeceras(tipo));
      res.end(contenido);
    };
    const json = (estado, valor) => enviar(estado, 'application/json', JSON.stringify(valor));
    const vivo = req.headers.accept === 'application/x-ndjson' ? enVivo(res, voz) : undefined;
    const fallo = (estado, mensaje) => (res.headersSent ? vivo.fallar(mensaje) : json(estado, { error: mensaje }));

    try {
      // Evita que otra web abierta en el navegador hable con los bots (DNS rebinding).
      if (!LOCAL.test(req.headers.host ?? '')) return json(403, { error: 'Solo acceso local.' });
      const ruta = new URL(req.url, 'http://localhost').pathname;
      if (ruta.startsWith('/api/')) {
        const resultado = await api(req, ruta, vivo);
        // Si lo que sale es una ficha, el modelo la va leyendo para la próxima vez.
        if (resultado.charla) cerebro.calentar?.(resultado);
        return vivo ? vivo.terminar(resultado) : json(200, resultado);
      }
      if (req.method === 'GET' && Object.hasOwn(WEB, ruta)) {
        const [archivo, tipo] = WEB[ruta];
        return enviar(200, tipo, await readFile(new URL(`../web/${archivo}`, import.meta.url)));
      }
      const pieza = req.method === 'GET' && ruta.match(CUERPO);
      if (pieza && c.DISENOS.includes(pieza[1])) {
        const archivo = new URL(`../cuerpos/${pieza[1]}/${pieza[2]}`, import.meta.url);
        const contenido = await readFile(archivo).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        if (contenido) return enviar(200, TIPOS[pieza[2].split('.').pop()], contenido);
      }
      json(404, { error: 'No existe.' });
    } catch (error) {
      if (error instanceof c.Invalido) return fallo(400, error.message);
      if (error instanceof NoExiste) return fallo(404, error.message);
      if (error instanceof SinVoz) return fallo(503, error.message);
      console.error(error);
      fallo(500, 'Algo ha fallado en el servidor.');
    }
  });
}
