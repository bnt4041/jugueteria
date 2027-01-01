// Sesiones de entreno y las recetas que salen de ellas. La sesión abierta va en la ficha
// (ficha.sesion) y al terminarla pasa a sesiones.json. Las recetas son de todos los robots,
// pero solo las usan cuando quien administra las ha aprobado.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalido, texto } from './caracter.js';
import { buscarOrden, claves, ENSENABLES, frasear, valeEn } from './ordenes.js';

const CABEZA = ['mirar_arriba', 'mirar_abajo', 'mirar_izquierda', 'mirar_derecha', 'mirar_frente', 'mirar_lados', 'asentir', 'negar'];
/** Lo que puede hacer una receta. Un punto del suelo no: es de un cuarto concreto. */
export const ACCIONES_RECETA = [...ENSENABLES.filter((a) => a !== 'ir_punto'), 'bailar', 'girar', ...CABEZA];
const pideRuedas = (accion) => accion !== 'ninguna' && !CABEZA.includes(accion);

const MAX_TURNOS = 200;
export const MAX_SESIONES = 100;
const MAX_RECETAS = 500;
const ahora = () => new Date().toISOString();

// --- La sesión ---------------------------------------------------------------

export function empezar(ficha, objetivo, usuario) {
  if (ficha.sesion) throw new Invalido('Ya hay una sesión abierta: termínala primero.');
  ficha.sesion = { id: randomUUID().slice(0, 8), objetivo: texto(objetivo, 120, 'lo que vais a entrenar'), inicio: ahora(), usuario, turnos: [], nombres: [] };
}

/** Apunta en la sesión abierta lo que se ha hablado desde los mensajes de `antes`. Sin fotos. */
export function anotarTurno(ficha, antes, { gente = [], escenario } = {}) {
  const s = ficha.sesion;
  if (!s) return;
  const nuevos = ficha.charla.filter((m) => !antes.has(m.id));
  const persona = nuevos.find((m) => m.quien === 'persona');
  const bot = nuevos.find((m) => m.quien === 'bot' && !m.propuesta);
  if (!persona || !bot) return;
  s.turnos = [...s.turnos, {
    id: bot.id, fecha: bot.fecha, escenario, dicho: persona.texto, respondido: bot.texto, accion: bot.accion ?? 'ninguna',
    cerebro: bot.cerebro ?? 'vista', ensenada: bot.ensenada, deSerie: bot.deSerie, receta: bot.receta, nota: null,
  }].slice(-MAX_TURNOS);
  s.nombres = [...new Set([...s.nombres, ...gente.map((p) => p.nombre)])];
}

/** Bien, mal o ruido; y si está mal, qué debería haber hecho. Sin nota se desmarca. */
export function marcar(sesion, { turno, nota, debia } = {}) {
  const t = sesion?.turnos.find((x) => x.id === turno);
  if (!t) throw new Invalido('Ese turno no está en la sesión.');
  if (![null, 'bien', 'mal', 'ruido'].includes(nota)) throw new Invalido('Nota desconocida.');
  t.nota = nota;
  delete t.debia;
  if (nota !== 'mal' || !debia) return;
  const dicho = String(debia.texto ?? '').trim().slice(0, 240);
  if (debia.tipo === 'respuesta') {
    if (!dicho) throw new Invalido('Escribe qué debería haber contestado.');
    t.debia = { tipo: 'respuesta', texto: dicho };
  } else if (debia.tipo === 'accion') {
    if (!ACCIONES_RECETA.includes(debia.accion)) throw new Invalido('Movimiento desconocido.');
    t.debia = { tipo: 'accion', accion: debia.accion };
  } else if (debia.tipo === 'nosabe') t.debia = { tipo: 'nosabe', texto: dicho };
  else throw new Invalido('No sé qué debería haber hecho.');
}

// --- De la sesión a las recetas ----------------------------------------------

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const suelto = (nombre, extra = '') => new RegExp(`${extra}(?<![\\p{L}\\p{N}])${escapar(nombre)}(?![\\p{L}\\p{N}])`, 'giu');

/** Los nombres de personas que no pueden salir de aquí. */
export const nombresDe = (ficha, nombres = []) =>
  [...new Set([...nombres, ...(ficha?.vistos ?? []).filter((v) => v.tipo === 'persona').map((v) => v.nombre)])].filter((n) => n.length > 1);

/** Quita los nombres de las personas y deja el del robot como «{nombre}», para el de quien la use. */
export function sinNombres(frase, nombres, robot) {
  let limpio = frase;
  for (const n of [...nombres].sort((a, b) => b.length - a.length)) limpio = limpio.replace(suelto(n, ',?\\s*'), '');
  if (robot) limpio = limpio.replace(suelto(robot), '{nombre}');
  return limpio.replace(/([¡¿])[\s,]+/g, '$1').replace(/^[\s,.;:]+/, '').replace(/\s+([,.!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

/** Lo que la sesión da para receta. Lo que ya hacen de serie todos los robots no la necesita. */
export function borradores(ficha, sesion) {
  const nombres = nombresDe(ficha, sesion.nombres);
  const limpio = (t) => sinNombres(t ?? '', nombres, ficha.nombre);
  return sesion.turnos.flatMap((t) => {
    const frase = limpio(t.dicho);
    const de = { bot: ficha.id, sesion: sesion.id, turno: t.id, objetivo: limpio(sesion.objetivo), nombres };
    const una = (tipo, resto) => (frasear(frase) ? [{ tipo, frases: [frase], ...resto, de }] : []);
    if (t.nota === 'mal') {
      if (t.debia?.tipo === 'accion') return una('orden', { accion: t.debia.accion, respuesta: '' });
      if (t.debia?.tipo === 'respuesta') return una('ejemplo', { respuesta: limpio(t.debia.texto) });
      return una('pendiente', { respuesta: limpio(t.debia?.texto) });
    }
    if (t.nota !== 'bien' || t.receta || t.cerebro === 'vista') return [];
    const propio = t.cerebro !== 'ordenes' && !t.deSerie; // lo ha decidido el modelo
    if (t.accion !== 'ninguna') {
      return (t.ensenada || propio) && ACCIONES_RECETA.includes(t.accion) ? una('orden', { accion: t.accion, respuesta: limpio(t.respondido) }) : [];
    }
    return propio ? una('ejemplo', { respuesta: limpio(t.respondido) }) : [];
  });
}

// --- El recetario ------------------------------------------------------------

const igual = (a, b) => a.tipo === b.tipo && frasear(a.frases[0]) === frasear(b.frases[0]) && (a.accion ?? '') === (b.accion ?? '')
  && (a.tipo !== 'ejemplo' || frasear(a.respuesta) === frasear(b.respuesta));

export function crearRecetas(raiz) {
  const archivo = join(raiz, 'recetas.json');
  let cola = Promise.resolve();

  async function todas() {
    try {
      return JSON.parse(await readFile(archivo, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  /** Lee, cambia y guarda sin que dos peticiones se pisen. */
  function cambiar(fn) {
    const turno = cola.then(async () => {
      const lista = await fn(await todas());
      await mkdir(raiz, { recursive: true });
      await writeFile(`${archivo}.tmp`, JSON.stringify(lista, null, 2), 'utf8');
      await rename(`${archivo}.tmp`, archivo);
      return lista;
    });
    cola = turno.catch(() => {});
    return turno;
  }

  return {
    todas,
    aprobadas: async () => (await todas()).filter((r) => r.estado === 'aprobada'),

    /** Rehace los borradores de una sesión sin tocar lo que ya se haya decidido. */
    proponer: (sesion, nuevas) => cambiar((lista) => {
      const quedan = lista.filter((r) => !(r.estado === 'borrador' && r.de.sesion === sesion));
      for (const nueva of nuevas) {
        if (quedan.some((r) => (r.de.sesion === sesion && r.de.turno === nueva.de.turno) || (r.estado !== 'descartada' && igual(r, nueva)))) continue;
        quedan.push({ id: randomUUID().slice(0, 8), ...nueva, estado: 'borrador', fecha: ahora() });
      }
      return quedan.slice(-MAX_RECETAS);
    }),

    /** Lo que decide quien administra: retocarla, compartirla, retirarla o descartarla. */
    editar: (id, d) => cambiar((lista) => {
      const r = lista.find((x) => x.id === id);
      if (!r) throw new Invalido('Esa receta ya no está.');
      const nueva = { ...r };
      if (d.frases !== undefined) nueva.frases = (Array.isArray(d.frases) ? d.frases : []).map((f) => String(f).trim().slice(0, 200)).filter((f) => frasear(f)).slice(0, 20);
      if (d.respuesta !== undefined) nueva.respuesta = String(d.respuesta).trim().slice(0, 300);
      if (d.accion !== undefined) nueva.accion = d.accion;
      if (d.estado !== undefined) {
        if (!['borrador', 'aprobada', 'descartada'].includes(d.estado)) throw new Invalido('Estado desconocido.');
        nueva.estado = d.estado;
      }
      if (nueva.estado === 'aprobada') {
        if (nueva.tipo === 'pendiente') throw new Invalido('Eso hay que programarlo: no se puede compartir como receta.');
        if (!nueva.frases.length) throw new Invalido('Escribe al menos una frase.');
        if (nueva.tipo === 'orden' && !ACCIONES_RECETA.includes(nueva.accion)) throw new Invalido('Movimiento desconocido.');
        if (nueva.tipo === 'ejemplo' && !nueva.respuesta) throw new Invalido('Escribe qué debe contestar.');
        const todo = [...nueva.frases, nueva.respuesta ?? ''].join(' ');
        const colado = (nueva.de.nombres ?? []).find((n) => suelto(n).test(todo));
        if (colado) throw new Invalido(`Quita el nombre «${colado}» antes de compartirla.`);
      }
      return lista.map((x) => (x.id === id ? nueva : x));
    }),

    /** Al borrar una sesión se van sus borradores; lo ya compartido se queda. */
    olvidarSesion: (sesion) => cambiar((lista) => lista.filter((r) => !(r.estado === 'borrador' && r.de.sesion === sesion))),
  };
}

const conSuNombre = (t, nombre) => t.replaceAll('{nombre}', nombre);

/** La orden compartida que corresponde a lo que oye, si tiene el cuerpo para cumplirla. */
export function ordenCompartida(recetas, dicho, ficha, escenario) {
  const ordenes = recetas.filter((r) => r.tipo === 'orden' && (ficha.cuerpo.ruedas || !pideRuedas(r.accion)))
    .flatMap((r) => r.frases.map((f) => ({
      frase: conSuNombre(f, ficha.nombre), accion: r.accion, respuesta: conSuNombre(r.respuesta ?? '', ficha.nombre), receta: r.id,
    })))
    .filter((o) => valeEn(o, escenario));
  return buscarOrden(ordenes, dicho, ficha.nombre);
}

/** Respuestas buenas a frases parecidas, para que el modelo las tenga delante. */
export function ejemplosPara(recetas, dicho, ficha, cuantos = 2) {
  const oidas = new Set(claves(dicho, ficha.nombre));
  if (!oidas.size) return [];
  return recetas.filter((r) => r.tipo === 'ejemplo')
    .map((r) => {
      const mejor = r.frases.map((f) => {
        const suyas = claves(conSuNombre(f, ficha.nombre), ficha.nombre);
        const comunes = suyas.filter((p) => oidas.has(p)).length;
        return { frase: conSuNombre(f, ficha.nombre), parecido: comunes / (suyas.length + oidas.size - comunes) };
      }).sort((a, b) => b.parecido - a.parecido)[0];
      return { ...mejor, respuesta: conSuNombre(r.respuesta, ficha.nombre), receta: r.id };
    })
    .filter((x) => x.parecido >= 0.5)
    .sort((a, b) => b.parecido - a.parecido)
    .slice(0, cuantos);
}
