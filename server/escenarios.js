// Los cuartos traídos de fuera (de un vídeo): se validan, se guardan y se suman a los del simulador.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Invalido, texto } from './caracter.js';
import { IMPORTADOS, registrarEscenario } from '../web/simulador.js';

const ID = /^mio_[0-9a-f]{8}$/;
const MAX_COSAS = 80;

function numero(x, min, max, que) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) throw new Invalido(`El escenario tiene mal ${que}.`);
  return Math.round(x * 1000) / 1000;
}

/** El archivo viene de fuera: solo pasa lo que el simulador entiende, dentro de sus medidas. */
export function validar(d) {
  if (d?.jugueteria !== 'escenario' || !Array.isArray(d.cosas)) throw new Invalido('Ese archivo no es un escenario.');
  if (d.cosas.length > MAX_COSAS) throw new Invalido('El escenario tiene demasiadas cosas.');
  const ancho = numero(d.ancho, 1, 12, 'el ancho'), fondo = numero(d.fondo, 1, 12, 'el fondo');
  const punto = (p, que) => ({ x: numero(p?.x, -ancho / 2, ancho / 2, que), y: numero(p?.y, -fondo / 2, fondo / 2, que) });
  const cosas = d.cosas.map((cosa) => {
    const comun = {
      ...punto(cosa, 'la posición de un mueble'),
      alto: numero(cosa.alto, 0.01, 3, 'la altura de un mueble'),
      color: /^#[0-9a-f]{6}$/i.test(cosa.color) ? cosa.color : '#8b7bb8',
    };
    if (cosa.tipo === 'bote') return { tipo: 'bote', ...comun, r: numero(cosa.r, 0.01, 2, 'un radio') };
    if (cosa.tipo !== 'caja') throw new Invalido('El escenario tiene una cosa que no conozco.');
    return {
      tipo: 'caja', ...comun,
      ancho: numero(cosa.ancho, 0.01, 12, 'el tamaño de un mueble'), fondo: numero(cosa.fondo, 0.01, 12, 'el tamaño de un mueble'),
      giro: numero(cosa.giro ?? 0, -7, 7, 'el giro de un mueble'),
    };
  });
  return {
    jugueteria: 'escenario', version: 1, nombre: texto(d.nombre, 40, 'el nombre'), ancho, fondo, cosas,
    inicio: { ...punto(d.inicio, 'la salida'), rumbo: numero(d.inicio?.rumbo ?? 0, -7, 7, 'la salida') },
    meta: punto(d.meta, 'la meta'),
  };
}

export function cargarEscenarios(raiz) {
  const carpeta = join(raiz, 'escenarios');
  let archivos;
  try {
    archivos = readdirSync(carpeta);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const archivo of archivos) {
    const id = archivo.replace(/\.json$/, '');
    if (!ID.test(id)) continue;
    try {
      registrarEscenario(id, validar(JSON.parse(readFileSync(join(carpeta, archivo), 'utf8'))));
    } catch (error) {
      console.warn(`Escenario ${archivo}: ${error.message}`);
    }
  }
}

export function guardarEscenario(raiz, datos) {
  const plano = validar(datos);
  const id = `mio_${randomUUID().slice(0, 8)}`;
  mkdirSync(join(raiz, 'escenarios'), { recursive: true });
  writeFileSync(join(raiz, 'escenarios', `${id}.json`), JSON.stringify(plano, null, 2), 'utf8');
  registrarEscenario(id, plano);
  return { id, ...plano };
}

export const importados = () => [...IMPORTADOS].map(([id, plano]) => ({ id, ...plano }));
