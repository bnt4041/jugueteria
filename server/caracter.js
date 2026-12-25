// La ficha de un bot y las únicas formas en que puede cambiar su carácter.
import { randomUUID } from 'node:crypto';
import { COMPONENTES, DE_SERIE } from './cuerpo.js';
import { claves, ENSENABLES, frasear } from './ordenes.js';
import { ESCENARIOS, PESOS } from '../web/simulador.js';

export const RASGOS = { curiosidad: 'Curiosidad', timidez: 'Timidez', humor: 'Humor', carino: 'Cariño' };
export const EMOCIONES = ['tranquilo', 'curioso', 'alegre', 'timido', 'triste', 'sorprendido', 'cansado'];
export const FORMAS = ['ovalados', 'redondos', 'cuadrados'];
/** Cuerpos diseñados para imprimir: cada uno es una carpeta de cuerpos/. */
export const DISENOS = ['tester'];
/** Lo máximo que la experiencia puede alejar un rasgo de su valor de partida. */
export const MARGEN = 25;

const MAX_CHARLA = 60;
const MAX_RECUERDOS = 200;
const MAX_CAMBIOS = 40;
const MAX_PENDIENTES = 20;
const MAX_DOCUMENTOS = 50;
const MAX_ORDENES = 100;
export const MAX_TEXTO = 200_000;

export class Invalido extends Error {}

const ahora = () => new Date().toISOString();
const limitar = (n, min, max) => Math.min(max, Math.max(min, n));

export function texto(valor, max, campo) {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  if (!limpio) throw new Invalido(`Falta ${campo}.`);
  return limpio.slice(0, max);
}

function rasgosDesde(entrada = {}, previos) {
  return Object.fromEntries(
    Object.keys(RASGOS).map((r) => {
      const n = Number(entrada[r] ?? previos?.[r] ?? 50);
      return [r, Number.isFinite(n) ? limitar(Math.round(n), 0, 100) : 50];
    }),
  );
}

function cuerpoDesde(entrada = {}, previo) {
  return Object.fromEntries(
    Object.keys(COMPONENTES).map((c) => [c, Boolean(entrada[c] ?? previo?.[c] ?? DE_SERIE(c))]),
  );
}

function ojosDesde(entrada = {}, previos = { forma: 'ovalados', color: '#1f2a37' }) {
  const forma = FORMAS.includes(entrada.forma) ? entrada.forma : previos.forma;
  const color = /^#[0-9a-f]{6}$/i.test(entrada.color ?? '') ? entrada.color : previos.color;
  return { forma, color };
}

function vozDesde(entrada = {}, previa = { hablante: 1, tono: 1.15 }) {
  const tono = Number(entrada.tono ?? previa.tono);
  return {
    hablante: [0, 1].includes(entrada.hablante) ? entrada.hablante : previa.hablante,
    tono: Number.isFinite(tono) ? limitar(tono, 0.8, 1.6) : previa.tono,
  };
}

/** Sin elegir nada, un bot que se llama como un diseño se queda con él. */
function disenoDesde(entrada, previo) {
  return entrada === '' || DISENOS.includes(entrada) ? entrada : previo;
}
const disenoPorNombre = (nombre) => DISENOS.find((d) => d === String(nombre ?? '').trim().toLowerCase()) ?? '';

const contextoDesde = (valor) => String(valor ?? '').trim().slice(0, 2000);

/** Rellena lo que les falta a las fichas creadas con versiones anteriores. */
export function completar(ficha) {
  ficha.voz ??= vozDesde();
  ficha.contexto ??= '';
  ficha.documentos ??= [];
  ficha.movimiento ??= {};
  ficha.ordenes ??= [];
  ficha.vistos ??= [];
  ficha.diseno ??= disenoPorNombre(ficha.nombre);
  ficha.cuerpo = cuerpoDesde({}, ficha.cuerpo);
  return ficha;
}

function reglasDesde(entrada, previas = []) {
  if (!Array.isArray(entrada)) return previas;
  return entrada.map((r) => String(r).trim().slice(0, 200)).filter(Boolean).slice(0, 20);
}

export function nuevaFicha(datos = {}) {
  const base = rasgosDesde(datos.rasgos);
  return {
    version: 1,
    id: randomUUID().slice(0, 8),
    nombre: texto(datos.nombre, 30, 'el nombre'),
    creado: ahora(),
    ojos: ojosDesde(datos.ojos),
    base,
    rasgos: { ...base },
    reglas: reglasDesde(datos.reglas, ['No inventes cosas que no has percibido.', 'Habla con amabilidad.']),
    cuerpo: cuerpoDesde(datos.cuerpo),
    voz: vozDesde(datos.voz),
    diseno: disenoDesde(datos.diseno, disenoPorNombre(datos.nombre)),
    contexto: contextoDesde(datos.contexto),
    documentos: [],
    movimiento: {},
    ordenes: [],
    vistos: [],
    recuerdos: [],
    pendientes: [],
    cambios: [],
    charla: [],
  };
}

/** Cambios hechos a mano en el Taller. Tocar un valor de partida reinicia ese rasgo. */
export function editarFicha(ficha, datos = {}) {
  if (datos.nombre !== undefined) ficha.nombre = texto(datos.nombre, 30, 'el nombre');
  if (datos.rasgos !== undefined) {
    const base = rasgosDesde(datos.rasgos, ficha.base);
    for (const r of Object.keys(RASGOS)) if (base[r] !== ficha.base[r]) ficha.rasgos[r] = base[r];
    ficha.base = base;
  }
  if (datos.ojos !== undefined) ficha.ojos = ojosDesde(datos.ojos, ficha.ojos);
  if (datos.reglas !== undefined) ficha.reglas = reglasDesde(datos.reglas, ficha.reglas);
  if (datos.cuerpo !== undefined) ficha.cuerpo = cuerpoDesde(datos.cuerpo, ficha.cuerpo);
  if (datos.voz !== undefined) ficha.voz = vozDesde(datos.voz, ficha.voz);
  if (datos.diseno !== undefined) ficha.diseno = disenoDesde(datos.diseno, ficha.diseno);
  if (datos.contexto !== undefined) ficha.contexto = contextoDesde(datos.contexto);
  return ficha;
}

export function anotar(ficha, mensaje) {
  const completo = { id: randomUUID().slice(0, 8), fecha: ahora(), ...mensaje };
  ficha.charla.push(completo);
  ficha.charla = ficha.charla.slice(-MAX_CHARLA);
  return completo;
}

export function recordar(ficha, contenido, origen = 'vivido') {
  const limpio = texto(contenido, 240, 'lo que debe recordar');
  if (ficha.recuerdos.some((r) => r.texto.toLowerCase() === limpio.toLowerCase())) return;
  ficha.recuerdos.push({ id: randomUUID().slice(0, 8), texto: limpio, origen, fecha: ahora() });
  ficha.recuerdos = ficha.recuerdos.slice(-MAX_RECUERDOS);
}

export function olvidar(ficha, id) {
  ficha.recuerdos = ficha.recuerdos.filter((r) => r.id !== id);
}

function cambiarRasgo(ficha, rasgo, delta, motivo, origen) {
  const antes = ficha.rasgos[rasgo];
  const min = Math.max(0, ficha.base[rasgo] - MARGEN);
  const max = Math.min(100, ficha.base[rasgo] + MARGEN);
  ficha.rasgos[rasgo] = limitar(antes + delta, min, max);
  const real = ficha.rasgos[rasgo] - antes;
  if (real !== 0) {
    ficha.cambios.push({ id: randomUUID().slice(0, 8), rasgo, delta: real, motivo, origen, fecha: ahora() });
    ficha.cambios = ficha.cambios.slice(-MAX_CAMBIOS);
  }
  return real;
}

export function deshacer(ficha, id) {
  const i = ficha.cambios.findIndex((c) => c.id === id);
  if (i < 0) throw new Invalido('Ese cambio ya no existe.');
  const [cambio] = ficha.cambios.splice(i, 1);
  ficha.rasgos[cambio.rasgo] = limitar(ficha.rasgos[cambio.rasgo] - cambio.delta, 0, 100);
}

/** Premiar (+1) o corregir (-1) una respuesta. Lo ensayado pesa la mitad. */
export function valorar(ficha, mensajeId, signo, correccion) {
  const i = ficha.charla.findIndex((m) => m.id === mensajeId && m.quien === 'bot');
  if (i < 0) throw new Invalido('Esa respuesta ya no está en la charla.');
  const mensaje = ficha.charla[i];
  if (mensaje.valorada) throw new Invalido('Esa respuesta ya está valorada.');
  if (signo !== 1 && signo !== -1) throw new Invalido('Valoración desconocida.');

  mensaje.valorada = signo;
  const delta = signo * (mensaje.origen === 'ensayo' ? 1 : 2);
  const motivo = `${signo > 0 ? 'Premio' : 'Corrección'}: «${mensaje.texto.slice(0, 60)}»`;
  const real = cambiarRasgo(ficha, mensaje.rasgo, delta, motivo, mensaje.origen);

  if (signo < 0 && typeof correccion === 'string' && correccion.trim()) {
    const previo = ficha.charla.slice(0, i).reverse().find((m) => m.quien !== 'bot');
    const situacion = previo ? `Ante «${previo.texto.slice(0, 80)}»` : 'En un caso así';
    recordar(ficha, `${situacion} es mejor responder: «${correccion.trim().slice(0, 100)}»`, mensaje.origen);
  }
  return real;
}

/** Lo que el bot cree haber aprendido queda pendiente hasta que alguien lo apruebe. */
export function proponer(ficha, { recuerdo, rasgo, delta, documento, origen }) {
  if (documento) {
    const ya = ficha.documentos.some((d) => d.fuente === documento.fuente)
      || ficha.pendientes.some((p) => p.documento?.fuente === documento.fuente);
    if (ya) return;
  }
  if (recuerdo) {
    const igual = (t) => t?.toLowerCase() === recuerdo.toLowerCase();
    if (ficha.recuerdos.some((r) => igual(r.texto)) || ficha.pendientes.some((p) => igual(p.recuerdo))) return;
  }
  if (!recuerdo && !rasgo && !documento) return;
  ficha.pendientes.push({ id: randomUUID().slice(0, 8), recuerdo, rasgo, delta, documento, origen });
  ficha.pendientes = ficha.pendientes.slice(-MAX_PENDIENTES);
}

export function resolver(ficha, id, aprobar) {
  const i = ficha.pendientes.findIndex((p) => p.id === id);
  if (i < 0) throw new Invalido('Ese aprendizaje ya no está pendiente.');
  const [p] = ficha.pendientes.splice(i, 1);
  if (!aprobar) return;
  if (p.recuerdo) recordar(ficha, p.recuerdo, p.origen);
  if (p.rasgo) cambiarRasgo(ficha, p.rasgo, p.delta, p.recuerdo ?? 'Experiencia', p.origen);
  return p.documento;
}

/** Guarda lo que ha entrenado en un escenario del Aula, o lo olvida. */
export function moverse(ficha, d) {
  if (!Object.hasOwn(ESCENARIOS, d.escenario)) throw new Invalido('Escenario desconocido.');
  if (d.olvidar === true) {
    delete ficha.movimiento[d.escenario];
    return;
  }
  const pesos = Array.isArray(d.pesos) && d.pesos.length === PESOS && d.pesos.every((x) => Number.isFinite(x) && Math.abs(x) < 100);
  const cifra = (n, max) => (Number.isFinite(n) ? limitar(Math.round(n), 0, max) : 0);
  if (!pesos) throw new Invalido('El entrenamiento no es válido.');
  ficha.movimiento[d.escenario] = {
    pesos: d.pesos, antes: cifra(d.antes, 100), limpio: cifra(d.limpio, 100), intentos: cifra(d.intentos, 1e9), fecha: ahora(),
  };
}

/** Apunta qué movimiento hacer al oír una frase; si ya tenía algo para ella, lo cambia. */
export function ensenarOrden(ficha, d) {
  const frase = texto(d.frase, 120, 'la frase');
  if (!ENSENABLES.includes(d.accion)) throw new Invalido('Movimiento desconocido.');
  const orden = { id: randomUUID().slice(0, 8), frase, accion: d.accion, fecha: ahora() };
  if (d.accion === 'ir_punto') {
    const { x, y } = d.punto ?? {};
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1.7 || Math.abs(y) > 1.4) throw new Invalido('Ese sitio está fuera del cuarto.');
    orden.punto = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }
  const suyas = claves(frase, ficha.nombre).join(' ');
  const misma = (o) => frasear(o.frase) === frasear(frase) || (suyas !== '' && claves(o.frase, ficha.nombre).join(' ') === suyas);
  ficha.ordenes = [...ficha.ordenes.filter((o) => !misma(o)), orden].slice(-MAX_ORDENES);
}

export function olvidarOrden(ficha, id) {
  ficha.ordenes = ficha.ordenes.filter((o) => o.id !== id);
}

/** Valida un documento nuevo y lo apunta en la ficha; el texto se guarda aparte. */
export function catalogar(ficha, { titulo, texto: contenido, fuente }) {
  if (ficha.documentos.length >= MAX_DOCUMENTOS) throw new Invalido('La biblioteca está llena: borra algún documento.');
  const documento = {
    id: randomUUID().slice(0, 8),
    titulo: texto(titulo, 120, 'el título'),
    texto: texto(contenido, MAX_TEXTO, 'el texto'),
    fuente: String(fuente ?? '').slice(0, 500),
  };
  const { texto: completo, ...indice } = documento;
  ficha.documentos.push({ ...indice, caracteres: completo.length, fecha: ahora() });
  return documento;
}
