// Servidor local: API de fichas y la web. Sin dependencias.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { crearAlmacen, NoExiste } from './almacen.js';
import * as c from './caracter.js';
import { pideAjuste, reaccion } from './ajustes.js';
import { confirma, propuesta } from './interpretar.js';
import { buscar } from './biblioteca.js';
import { crearInternet, temaBuscado } from './internet.js';
import { crearVoz, SinVoz } from './voz.js';
import { porFrases, seLee } from './frases.js';
import { ESCENARIOS } from '../web/simulador.js';
import { cargarEscenarios, guardarEscenario, importados } from './escenarios.js';
import { mirarEntorno, pideRepasar } from './entorno.js';
import { accionesPosibles, COMPONENTES, contarPractica, loQuePiden, percibir, pideMoverse, SUCESOS } from './cuerpo.js';
import { buscarOrden, pideUnSitio, SOLO_CUARTO, valeEn } from './ordenes.js';
import { aprender, loQueEnsenan, olvidarVisto, pideDedos, pideMirar, reconocer, senalar } from './conocidos.js';
import { crearVista, SinVista } from './vista.js';
import { correos, crearUsuarios, Prohibido } from './usuarios.js';

const WEB = {
  '/': ['index.html', 'text/html'],
  '/portada': ['portada/portada.html', 'text/html'],
  '/privacidad': ['portada/privacidad.html', 'text/html'],
  '/cookies': ['portada/cookies.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/estilos.css': ['estilos.css', 'text/css'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/simulador.js': ['simulador.js', 'text/javascript'],
  '/escena.js': ['escena.js', 'text/javascript'],
  '/aula-virtual.js': ['aula-virtual.js', 'text/javascript'],
  '/entrenador.js': ['entrenador.js', 'text/javascript'],
  '/oido.js': ['oido.js', 'text/javascript'],
};
/** La portada, para quien aún no ha entrado. Es lo único que el inicio de sesión deja ver sin cuenta. */
const PORTADA = /^\/portada\/([a-z]+\.(css|js|svg|woff2|png))$/;
/** Del cuerpo diseñado solo se sirven el visor y las piezas. */
const CUERPO = /^\/cuerpos\/([a-z0-9-]+)\/(visor\.html|visor\.js|visor-datos\.js|cableado\.svg|stl\/[a-z_]+\.stl)$/;
const TIPOS = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', stl: 'model/stl', woff2: 'font/woff2', png: 'image/png' };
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
  'content-type': /^(audio|font|image\/png)/.test(tipo) ? tipo : `${tipo}; charset=utf-8`,
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:; img-src 'self' data: blob:",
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
    frase(frase, hablante, senal) {
      cola = cola.then(async () => {
        // Si ya le han cortado, ni se molesta en ponerle voz. Y un «...» no suena: Piper falla con él.
        if (hablante === undefined || senal?.aborted || !seLee(frase)) return escribir({ frase });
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

export function crearApp({ datos, cerebro, internet = crearInternet(), voz = crearVoz(), vista = crearVista(), dominio, admin }) {
  const almacen = crearAlmacen(datos);
  const usuarios = crearUsuarios(datos, admin);
  cargarEscenarios(datos);
  /** Lo que cada bot está contestando ahora, para poder cortarle. */
  const contestando = new Map();

  /** Un turno completo: lo que entra, lo que contesta el bot y lo que cree haber aprendido. */
  async function turno(ficha, entrada, origen, { conVoz, vivo, escenario = 'casa', semilla = 0, en } = {}) {
    const puedeMoverse = (entrada.tipo === 'suceso' && entrada.suceso !== 'practica') || pideMoverse(entrada.texto);
    const conRuedas = entrada.tipo === 'charla' && ficha.cuerpo.ruedas;
    // Lo que le han enseñado manda sobre todo lo demás.
    const aqui = ficha.ordenes.filter((o) => valeEn(o, escenario));
    const aprendida = conRuedas ? buscarOrden(aqui, entrada.texto, ficha.nombre) : null;
    // Si acababa de preguntar «¿quieres que…?», primero va la contestación. Solo vale para este turno.
    const preguntado = entrada.tipo === 'charla' ? ficha.propuesta : null;
    if (preguntado) delete ficha.propuesta;
    const sino = preguntado ? confirma(entrada.texto, ficha.nombre) : null;
    if (sino) {
      c.juzgar(ficha, preguntado, sino === 'si');
      await almacen.diario(ficha.id, { interpretado: preguntado.frase, cambio: preguntado.cambio, acierto: sino === 'si' });
    }
    // Después, lo que pide cambiar de sí mismo; y si solo reacciona, eso también le va cambiando.
    const ajuste = entrada.tipo === 'charla' && !aprendida && !sino ? pideAjuste(entrada.texto, ficha.nombre) : null;
    const ajustado = sino === 'no' ? 'Vale, lo dejo como está. Me lo apunto para no repetirlo.'
      : sino === 'si' ? c.ajustar(ficha, preguntado.ajuste) ?? 'Eso ya no lo puedo aplicar.'
        : ajuste ? c.ajustar(ficha, ajuste) : null;
    const sentido = entrada.tipo === 'charla' && !aprendida && !ajustado ? reaccion(entrada.texto) : null;
    if (sentido) c.reaccionar(ficha, sentido, entrada.texto);
    const libre = !aprendida && !ajustado;
    const enOtroSitio = conRuedas && libre ? buscarOrden(ficha.ordenes, entrada.texto, ficha.nombre) : null;
    const pedido = conRuedas && libre && !enOtroSitio ? loQuePiden(entrada.texto) : null;
    // Lo que quiere hacer pero no existe donde está: lo dice, en vez de irse a otro escenario.
    const falta = SOLO_CUARTO[escenario === 'casa' ? null : enOtroSitio?.accion ?? pedido];
    // Preguntar por lo que hay en el escenario o mandarle a algo que se ve.
    const alrededor = entrada.tipo === 'charla' && libre ? mirarEntorno({ dicho: entrada.texto, escenario, semilla, en, cuerpo: ficha.cuerpo, pedido,
      antes: ficha.charla.filter((m) => m.quien === 'persona').slice(-4).reverse().map((m) => m.texto),
    }) : {};
    // «¿Seguro? Míralo bien» sigue preguntando por los dedos de antes.
    const antesDicho = ficha.charla.findLast((m) => m.quien === 'persona' && !pideRepasar(m.texto))?.texto;
    const dedos = entrada.tipo === 'charla' && libre && (pideDedos(entrada.texto) || (pideRepasar(entrada.texto) && Boolean(antesDicho) && pideDedos(antesDicho)));
    // Sin pasar por el modelo: lo aprendido se hace tal cual, y lo que no sabe lo dice en vez de inventar.
    let fija = null;
    if (aprendida) {
      fija = { texto: aprendida.accion === 'ninguna' ? 'Vale, me quedo quieto.' : '¡Voy! Eso me lo enseñaste.', emocion: 'alegre', accion: aprendida.accion };
    } else if (ajustado) {
      // Marcada como «vista»: no es una respuesta que se premie ni un movimiento que se enseñe.
      fija = { texto: ajustado, emocion: 'alegre', accion: 'ninguna', vista: true };
    } else if (dedos) {
      const texto = ficha.cuerpo.camara ? 'Todavía no sé contar dedos. Reconozco caras y las cosas que me enseñes.' : 'No tengo cámara para verlos.';
      fija = { texto, emocion: 'curioso', accion: 'ninguna' };
    } else if (falta) {
      fija = { texto: `Aquí no hay ${falta}. Eso está en «${ESCENARIOS.casa.nombre}».`, emocion: 'curioso', accion: 'ninguna' };
    } else if (enOtroSitio) {
      const donde = ESCENARIOS[enOtroSitio.escenario ?? 'casa'].nombre;
      fija = { texto: `Ese sitio lo aprendí en «${donde}», aquí no sé cuál es. ¿Me enseñas?`, emocion: 'curioso', accion: 'ninguna', porAprender: true };
    } else if (alrededor.fija) {
      fija = alrededor.fija;
    } else if (pedido === 'pasear') {
      fija = { texto: '¡Voy a dar una vuelta!', emocion: 'alegre', accion: 'pasear' };
    } else if(conRuedas && libre && !pedido && pideUnSitio(entrada.texto) && !temaBuscado(entrada.texto)) {
      fija = { texto: 'Todavía no sé ir ahí. ¿Me enseñas?', emocion: 'curioso', accion: 'ninguna', porAprender: true };
    }
    // Preguntar por lo que se ve sin enseñarle nada: que no se lo invente.
    if (!fija && entrada.tipo === 'charla' && ficha.cuerpo.camara && pideMirar(entrada.texto)) {
      fija = { texto: 'Enciende la cámara o mándame una foto y te lo digo.', emocion: 'curioso', accion: 'ninguna' };
    }
    const acciones = pedido ? ['ninguna', pedido] : puedeMoverse
      ? accionesPosibles(ficha.cuerpo).filter((a) => escenario === 'casa' || !Object.hasOwn(SOLO_CUARTO, a))
      : ['ninguna'];

    // Lo que puede consultar: sus documentos y, si tiene internet y se lo piden, Wikipedia.
    // «Busca la pelota» es una orden, no una consulta.
    const tema = entrada.tipo === 'charla' && !pedido && !fija ? temaBuscado(entrada.texto) : null;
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
    const consulta = entrada.tipo === 'charla' && !fija ? buscar(await almacen.biblioteca(ficha.id), entrada.texto) : [];
    if (hallazgo) consulta.unshift({ titulo: `Wikipedia: ${hallazgo.titulo}`, texto: hallazgo.texto.slice(0, 1500) });

    const hablante = conVoz === true && ficha.cuerpo.altavoz ? ficha.voz.hablante : undefined;
    const corte = new AbortController();
    contestando.set(ficha.id, corte);
    const frases = vivo && porFrases((frase) => vivo.frase(frase, hablante, corte.signal));
    const anterior = ficha.charla.findLast((m) => m.quien === 'bot' && !m.vista);
    const r = fija ? { ...fija, rasgo: 'curiosidad', cerebro: 'ordenes' }
      : await cerebro.responder({ ficha, entrada, acciones, consulta, nota, entorno: alrededor.nota, alTexto: frases?.avanzar, senal: corte.signal });
    frases?.terminar(r.texto);
    if (pedido) r.accion = pedido;
    const fuentes = [...new Set(consulta.map((x) => x.titulo))];
    c.anotar(ficha, { quien: entrada.tipo === 'suceso' ? 'mundo' : 'persona', texto: entrada.texto, origen });
    const respuesta = c.anotar(ficha, {
      quien: 'bot', texto: r.texto, emocion: r.emocion, accion: r.accion, punto: aprendida?.punto ?? r.punto, porAprender: r.porAprender, rasgo: r.rasgo, vista: r.vista,
      sinVoz: !ficha.cuerpo.altavoz, aviso: r.aviso ?? sinRed, fuentes, origen,
    });
    // Lo que no es una frase conocida lo interpreta el modelo, ya contestado para no retrasarle. No aplica nada: pregunta.
    const interpretable = entrada.tipo === 'charla' && !fija && !sentido && !puedeMoverse && !tema && entrada.texto.length <= 160;
    if (interpretable && !corte.signal.aborted) {
      const salida = await cerebro.interpretar({ dicho: entrada.texto, anterior: anterior?.texto, vistos: ficha.interpretaciones }, corte.signal);
      const idea = propuesta(salida, entrada.texto);
      const sobreRespuesta = idea?.ajuste.tipo === 'valorar';
      if (idea && !(sobreRespuesta && (!anterior || anterior.valorada))) {
        if (sobreRespuesta) {
          // Se premia la respuesta de antes; la de ahora solo reacciona a eso.
          idea.ajuste = { ...idea.ajuste, mensaje: anterior.id };
          respuesta.vista = true;
        }
        ficha.propuesta = { cambio: idea.cambio, ajuste: idea.ajuste, frase: entrada.texto };
        c.anotar(ficha, { quien: 'bot', texto: idea.pregunta, emocion: r.emocion, accion: 'ninguna', rasgo: 'curiosidad', vista: true, sinVoz: !ficha.cuerpo.altavoz, origen });
        vivo?.frase(idea.pregunta, hablante, corte.signal);
      }
    }
    contestando.delete(ficha.id);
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

  /** Un turno mirando una foto: aprende quién o qué es, o dice lo que reconoce. */
  async function mirar(ficha, d, vivo) {
    const dicho = typeof d.texto === 'string' ? d.texto.trim().slice(0, 500) : '';
    const hablante = d.voz === true && ficha.cuerpo.altavoz ? ficha.voz.hablante : undefined;
    const mini = typeof d.mini === 'string' && d.mini.startsWith('data:image/jpeg;base64,') && d.mini.length < 30_000 ? d.mini : undefined;
    let ensenar = d.ensenar ?? loQueEnsenan(dicho);
    let emocion = 'curioso';
    let respuesta;

    if (!ficha.cuerpo.camara) respuesta = 'No tengo cámara para verlo.';
    else {
      const base64 = c.texto(d.foto, 2_000_000, 'la foto');
      const mirada = await vista.mirar(Buffer.from(base64, 'base64'));
      const muestras = await almacen.muestras(ficha.id);
      if (ensenar) {
        const tipo = ensenar.tipo ?? (mirada.caras.length ? 'persona' : 'cosa');
        try {
          const { visto, muestras: nuevas } = aprender(ficha, muestras, { nombre: ensenar.nombre, tipo, foto: mini }, mirada);
          await almacen.guardarMuestras(ficha.id, nuevas);
          await almacen.diario(ficha.id, { conoce: visto.nombre, tipo });
          emocion = 'alegre';
          respuesta = tipo === 'persona' ? `Encantado, ${visto.nombre}. Ya sé cómo eres.` : `Vale, esto es «${visto.nombre}». Me lo apunto.`;
          if (visto.fotos < 3) respuesta += ' Enséñamelo desde otro lado para reconocerlo mejor.';
        } catch (error) {
          if (!(error instanceof c.Invalido) || d.ensenar) throw error;
          respuesta = error.message;
        }
      } else {
        const { personas, desconocidos, cosa } = reconocer(ficha, muestras, mirada);
        const partes = [];
        if (personas.length) partes.push(`Veo a ${personas.join(' y a ')}.`);
        if (cosa) partes.push(`Eso es «${cosa.nombre}».`);
        if (partes.length) emocion = 'alegre';
        // Se describe si no reconoce nada o si le preguntan algo que no es solo un nombre.
        const abierta = dicho && !/\b(quien|que es|reconoces|conoces)\b/i.test(dicho.normalize('NFD').replace(/\p{Diacritic}/gu, ''));
        if (!partes.length || abierta) {
          const descripcion = await vista.describir(base64, abierta ? dicho : '');
          if (descripcion) partes.push(descripcion);
        }
        if (!personas.length && !cosa) {
          if (desconocidos) partes.push('A quien veo no lo conozco todavía. ¿Quién es?');
          else partes.push(partes.length ? '¿Me dices cómo se llama?' : 'No sé qué es. ¿Me lo enseñas?');
        }
        respuesta = partes.join(' ');
      }
    }

    const frases = vivo && porFrases((frase) => vivo.frase(frase, hablante), 800);
    frases?.terminar(respuesta);
    const porDefecto = ensenar ? `Esto es ${ensenar.nombre}` : '¿Qué ves?';
    c.anotar(ficha, { quien: 'persona', texto: dicho || porDefecto, foto: mini, origen: 'vivido' });
    c.anotar(ficha, { quien: 'bot', texto: respuesta, emocion, accion: 'ninguna', rasgo: 'curiosidad', vista: true, sinVoz: !ficha.cuerpo.altavoz, origen: 'vivido' });
    await almacen.diario(ficha.id, { origen: 'vivido', entrada: dicho || porDefecto, respuesta, cerebro: 'vista' });
  }

  /** Lo que tiene delante ahora, para la videollamada. No apunta ni aprende nada. */
  async function vistazo(ficha, d) {
    if (!ficha.cuerpo.camara) return { ciego: true, caras: [], cosa: null };
    const mirada = await vista.mirar(Buffer.from(c.texto(d.foto, 2_000_000, 'la foto'), 'base64'));
    return senalar(ficha, await almacen.muestras(ficha.id), mirada);
  }

  async function archivar(ficha, datosDoc) {
    const documento = c.catalogar(ficha, datosDoc);
    await almacen.guardarBiblioteca(ficha.id, [...(await almacen.biblioteca(ficha.id)), documento]);
    await almacen.diario(ficha.id, { documento: documento.titulo, fuente: documento.fuente });
  }

  const acciones = {
    documento: async (ficha, d) => {
      await archivar(ficha, { titulo: d.titulo, texto: d.texto });
      if (d.enChat !== true) return;
      const { titulo } = ficha.documentos.at(-1);
      c.anotar(ficha, { quien: 'persona', texto: `Te mando «${titulo}»`, origen: 'vivido' });
      c.anotar(ficha, { quien: 'bot', texto: 'Leído y guardado en mi biblioteca. Pregúntame lo que quieras.', emocion: 'alegre', accion: 'ninguna', rasgo: 'curiosidad', vista: true, sinVoz: !ficha.cuerpo.altavoz, origen: 'vivido' });
    },
    mirar,
    visto: async (ficha, d) => {
      await almacen.guardarMuestras(ficha.id, olvidarVisto(ficha, await almacen.muestras(ficha.id), d.olvidar));
    },
    pagina: async (ficha, d) => archivar(ficha, await internet.leerPagina(c.texto(d.url, 500, 'la dirección'))),
    'borrar-documento': async (ficha, d) => {
      ficha.documentos = ficha.documentos.filter((x) => x.id !== d.id);
      await almacen.guardarBiblioteca(ficha.id, (await almacen.biblioteca(ficha.id)).filter((x) => x.id !== d.id));
    },
    hablar: async (ficha, d, vivo) => {
      const dicho = c.texto(d.texto, 500, 'el mensaje');
      // Con la cámara encendida, solo mira si lo que le dicen va de lo que hay delante.
      if (d.foto && !pideDedos(dicho) && (pideMirar(dicho) || loQueEnsenan(dicho))) return mirar(ficha, d, vivo);
      const escenario = Object.hasOwn(ESCENARIOS, d.escenario) ? d.escenario : 'casa';
      // Cómo está montado y dónde está él, para que hable de lo mismo que se ve en pantalla.
      const semilla = Number.isInteger(d.semilla) && d.semilla > 0 && d.semilla <= 1_000_001 ? d.semilla : 0;
      const en = Number.isFinite(d.en?.x) && Number.isFinite(d.en?.y) ? { x: d.en.x, y: d.en.y } : undefined;
      return turno(ficha, { tipo: 'charla', texto: dicho }, 'vivido', { conVoz: d.voz, vivo, escenario, semilla, en });
    },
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
    orden: async (ficha, d) => {
      if (d.olvidar) return c.olvidarOrden(ficha, d.olvidar);
      c.ensenarOrden(ficha, d);
      await almacen.diario(ficha.id, { orden: d.frase, accion: d.accion, punto: d.punto, escenario: d.escenario });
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

  /** A quien no administra no se le enseña con quién más comparte el bot. */
  const paraEl = (valor, quien) => {
    if (quien.admin || !valor?.usuarios) return valor;
    const { usuarios: _, ...resto } = valor;
    return resto;
  };
  const soloAdmin = (quien) => {
    if (!quien.admin) throw new Prohibido('Solo lo puede hacer el administrador.');
  };
  const tieneBots = async (quien) => quien.admin || (await almacen.listar(quien.correo)).length > 0;

  async function api(req, ruta, vivo, quien) {
    const [recurso, id, accion, sobra] = ruta.split('/').slice(2);
    const get = req.method === 'GET';
    if (sobra !== undefined) throw new NoExiste('No existe.');
    // Tipos que obligan al navegador a pedir permiso antes de cruzar desde otra web.
    const esperado = recurso === 'oir' ? 'audio/' : 'application/json';
    if (!get && !req.headers['content-type']?.startsWith(esperado)) {
      throw new c.Invalido('Tipo de contenido no válido.');
    }

    // Antes de nada: un bot que no es suyo es como si no existiera.
    if (recurso === 'bots' && id && !quien.admin && !(await almacen.leer(id)).usuarios?.includes(quien.correo)) {
      throw new NoExiste('Ese bot no existe.');
    }

    if (recurso === 'oir' && req.method === 'POST' && !id) {
      // Transcribir gasta máquina: no para quien se acaba de registrar y aún no tiene bot.
      if (!(await tieneBots(quien))) throw new Prohibido('Todavía no tienes ningún bot.');
      return { texto: await voz.transcribir(await cuerpoCrudo(req, 5_000_000)) };
    }
    if (recurso === 'estado' && get && !id) {
      const yo = usuarios.activo ? { yo: quien, registrados: quien.admin ? await usuarios.registrados() : undefined } : {};
      return { voz: await voz.estado(), vista: await vista.estado(), cerebro: await cerebro.estado(), rasgos: c.RASGOS, componentes: COMPONENTES, sucesos: SUCESOS, formas: c.FORMAS, disenos: c.DISENOS, margen: c.MARGEN, ...yo };
    }
    if (recurso === 'escenarios' && !id) {
      // Los cuartos salen de vídeos de una casa: solo para quien tiene algún bot.
      if (get) return (await tieneBots(quien)) ? importados() : [];
      if (req.method === 'POST') {
        soloAdmin(quien);
        return guardarEscenario(datos, await cuerpoJson(req, 100_000));
      }
    }
    if (recurso === 'bots' && !id) {
      if (get) return almacen.listar(quien.admin ? undefined : quien.correo);
      if (req.method === 'POST') {
        soloAdmin(quien);
        const pedido = await cuerpoJson(req);
        const ficha = c.nuevaFicha(pedido);
        if (pedido.usuarios !== undefined) ficha.usuarios = correos(pedido.usuarios);
        await almacen.guardar(ficha);
        return ficha;
      }
    }
    if (recurso === 'bots' && id && !accion) {
      if (get) return almacen.leer(id);
      if (req.method === 'PUT') {
        const datosNuevos = await cuerpoJson(req);
        return almacen.cambiar(id, (f) => {
          c.editarFicha(f, datosNuevos);
          if (quien.admin && datosNuevos.usuarios !== undefined) f.usuarios = correos(datosNuevos.usuarios);
        });
      }
    }
    // No espera turno: llega justo mientras el turno está en marcha.
    if (recurso === 'bots' && id && accion === 'callar' && req.method === 'POST') {
      contestando.get(id)?.abort();
      return {};
    }
    // Fuera de las acciones: solo lee, así que no reescribe la ficha.
    if (recurso === 'bots' && id && accion === 'vistazo' && req.method === 'POST') {
      return vistazo(await almacen.leer(id), await cuerpoJson(req, 2_500_000));
    }
    if (recurso === 'bots' && id && req.method === 'POST' && Object.hasOwn(acciones, accion)) {
      const grande = { documento: 1_500_000, hablar: 2_500_000, mirar: 2_500_000 };
      const d = await cuerpoJson(req, grande[accion] ?? 20_000);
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
      // Un dominio propio solo se admite si se configura; delante tiene que ir quien pida la contraseña.
      const host = req.headers.host ?? '';
      if (!LOCAL.test(host) && !(dominio && host === dominio)) return json(403, { error: 'Solo acceso local.' });
      const ruta = new URL(req.url, 'http://localhost').pathname;
      if (ruta.startsWith('/api/')) {
        const quien = await usuarios.quien(req);
        const resultado = paraEl(await api(req, ruta, vivo, quien), quien);
        // Si lo que sale es una ficha, el modelo la va leyendo para la próxima vez.
        if (resultado.charla) cerebro.calentar?.(resultado);
        return vivo ? vivo.terminar(resultado) : json(200, resultado);
      }
      // Con usuarios, en la raíz está la portada y la aplicación en /jugar. En el PC se abre directamente.
      const pagina = ruta === '/jugar' ? '/' : ruta === '/' && usuarios.activo ? '/portada' : ruta;
      if (req.method === 'GET' && Object.hasOwn(WEB, pagina)) {
        const [archivo, tipo] = WEB[pagina];
        return enviar(200, tipo, await readFile(new URL(`../web/${archivo}`, import.meta.url)));
      }
      const suelto = req.method === 'GET' && ruta.match(PORTADA);
      if (suelto) {
        const contenido = await readFile(new URL(`../web/portada/${suelto[1]}`, import.meta.url)).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        if (contenido) return enviar(200, TIPOS[suelto[2]], contenido);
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
      if (error instanceof Prohibido) return fallo(403, error.message);
      if (error instanceof NoExiste) return fallo(404, error.message);
      if (error instanceof SinVoz || error instanceof SinVista) return fallo(503, error.message);
      console.error(error);
      fallo(500, 'Algo ha fallado en el servidor.');
    }
  });
}
