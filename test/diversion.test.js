import test from 'node:test';
import { leerGente, mirarEntorno, traerPelota } from '../server/entorno.js';
import { buscarOrden } from '../server/ordenes.js';
import { loQuePiden, pideBateria, pideLoQueNoSabe } from '../server/cuerpo.js';
import { aPorLaPelota, crearMundo, crearSim, hueco, paso, ponerPersonas } from '../web/simulador.js';
import assert from 'node:assert/strict';
import { gestoCabeza, pideCabeza, fiesta, pideBailar, pideGirar, pideMusica } from '../server/cuerpo.js';
import { crearInternet, pideBuscarLoDicho, pideInternet, temaAnterior, temaBuscado } from '../server/internet.js';
import { decirFecha, pideFecha } from '../server/cuerpo.js';
import { crearHistorial } from '../server/cerebro/ollama.js';

test('entiende que le piden música, baile o media vuelta', () => {
  assert.equal(pideMusica('pon música y baila!'), 'alegre');
  assert.equal(pideMusica('ponme una canción tranquila'), 'tranquila');
  assert.equal(pideMusica('Cántame algo'), 'alegre');
  assert.equal(pideMusica('para la música'), 'parar');
  assert.equal(pideMusica('pon música para bailar'), 'alegre');
  for (const frase of ['me gusta la música', 'me encanta', 'estudio con música']) assert.equal(pideMusica(frase), null, frase);
  assert.equal(pideBailar('me gustaria que estuvieras contento y bailando'), true);
  assert.equal(pideBailar('¿te gusta bailar?'), false);
  assert.equal(pideBailar('deja de bailar'), false);
  assert.equal(pideGirar('date la vuelta'), true);
  assert.equal(pideGirar('date una vuelta'), false);
});

test('baila y suena según las piezas que tenga', () => {
  assert.deepEqual(fiesta({ ruedas: true, altavoz: true }, true, null), { texto: '¡Música y a bailar!', emocion: 'alegre', accion: 'bailar', musica: 'alegre' });
  assert.equal(fiesta({ ruedas: false, altavoz: true }, true, null).accion, 'ninguna');
  assert.equal(fiesta({ ruedas: true, altavoz: false }, false, 'alegre').musica, undefined);
});

test('busca en internet con su buscador y sin él no hace nada', async () => {
  assert.equal(temaBuscado('Busca en internet noticias de robots'), 'noticias de robots');
  assert.equal(temaBuscado('¿Cuánto mide el Teide? Búscalo en internet'), 'Cuánto mide el Teide');
  assert.equal(temaBuscado('¿qué tiempo hace en Madrid?'), 'tiempo hace en Madrid');
  assert.equal(temaBuscado('dime las noticias de ciencia'), 'noticias de ciencia');
  assert.equal(pideInternet('busca los volcanes'), true);
  assert.equal(pideInternet('¿qué es un volcán?'), false);
  assert.equal(await crearInternet().buscar('volcanes'), null);
  let pedida;
  const internet = crearInternet({
    buscador: 'http://buscador:8080',
    pedir: async (url) => {
      pedida = url;
      return Response.json({ results: [{ url: 'https://www.ejemplo.es/a', title: 'El Teide', content: 'Mide <b>3715</b> metros.' }, { url: 'https://x.es', title: 'sin texto' }] });
    },
  });
  assert.deepEqual(await internet.buscar('Teide'), { titulo: 'Internet: ejemplo.es', texto: 'El Teide: Mide 3715 metros.' });
  assert.match(pedida, /safesearch=2/);
});

test('sus preguntas de «¿quieres que…?» y las respuestas cortadas no vuelven al modelo', () => {
  const charla = [
    { id: 'a', quien: 'persona', texto: 'hola' },
    { id: 'b', quien: 'bot', texto: '…' },
    { id: 'c', quien: 'bot', texto: '¿Quieres que sea más cariñoso?', propuesta: true },
    { id: 'd', quien: 'bot', texto: 'Hola.' },
  ];
  assert.deepEqual(crearHistorial()({ id: 'x', charla }).map((m) => m.content), ['hola', 'Hola.']);
});

test('mueve la cabeza cuando se lo piden y no lo confunde con girar el cuerpo', () => {
  assert.equal(pideCabeza('tester! mira hacia el techo'), 'mirar_arriba');
  assert.equal(pideCabeza('Agacha la cabeza'), 'mirar_abajo');
  assert.equal(pideCabeza('gira la cabeza a la izquierda'), 'mirar_izquierda');
  assert.equal(pideCabeza('mira a la derecha'), 'mirar_derecha');
  assert.equal(pideCabeza('mira al frente'), 'mirar_frente');
  assert.equal(pideCabeza('mueve la cabeza'), 'mirar_lados');
  assert.equal(pideCabeza('di que sí con la cabeza'), 'asentir');
  for (const frase of ['mira quién soy', 'date la vuelta', '¿qué hay arriba?', 'no mires abajo', 've a la puerta']) assert.equal(pideCabeza(frase), null, frase);
  assert.equal(gestoCabeza('mirar_arriba').accion, 'mirar_arriba');
});

test('las personas del cuarto estorban, se nombran y puede ir con ellas', () => {
  const cuerpo = { camara: true, ruedas: true };
  const gente = leerGente([{ nombre: 'Ana <b>', x: 0, y: 0 }, { nombre: '', x: 1, y: -0.7 }, { nombre: 'x', x: 'no' }]);
  assert.deepEqual(gente.map((p) => p.nombre), ['Ana b', 'Persona 2']);
  const uno = leerGente([{ nombre: 'Ana', x: 0, y: 0 }]);
  const mundo = crearMundo('casa');
  ponerPersonas(mundo, uno);
  assert.ok(hueco(mundo, 0, 0) < 0);
  const pedir = (dicho, extra) => mirarEntorno({ dicho, cuerpo, gente: uno, en: { x: -1.45, y: -0.3 }, ...extra }).fija;
  assert.equal(pedir('¿a quién ves?').texto, 'Veo a Ana.');
  assert.match(pedir('¿qué ves?').texto, /Y a Ana\./);
  assert.equal(pedir('mira a Ana').accion, 'mirar_persona');
  const voy = pedir('ve con Ana');
  assert.equal(voy.accion, 'ir_punto');
  const lejos = Math.hypot(voy.punto.x, voy.punto.y);
  assert.ok(lejos > 0.15 && lejos < 0.45, String(lejos));
  assert.equal(pedir('¿quién hay?', { gente: [] }), undefined);
  assert.equal(pedir('¿quién soy?'), undefined);
  assert.match(mirarEntorno({ dicho: 'hola, ¿qué tal?', cuerpo, gente: uno }).nota, /está Ana/);
});

test('entiende que le piden la pelota y no promete lo que no sabe', () => {
  assert.equal(loQuePiden('vale! tirame la pelota!!'), 'traer_pelota');
  assert.equal(loQuePiden('Tester! traeme la pelota de nuevo!'), 'traer_pelota');
  assert.equal(loQuePiden('yo bien amigo!!! puedes jugar conmigo a la pelota?'), 'traer_pelota');
  assert.equal(loQuePiden('juega con la pelota'), 'jugar_pelota');
  assert.equal(loQuePiden('no me tires la pelota'), null);
  assert.ok(pideBateria('como andas de carga?'));
  assert.ok(!pideBateria('me gusta la batería de esa canción'));
  assert.match(pideLoQueNoSabe('tráeme el cubo amarillo').texto, /brazos/);
  assert.ok(pideLoQueNoSabe('escóndete detrás').porAprender);
  for (const frase of ['dame un consejo', 'sígueme contando', 'cuéntame un chiste']) assert.equal(pideLoQueNoSabe(frase), null, frase);
  const ordenes = [{ frase: 'traeme la pelota', accion: 'traer_pelota' }];
  assert.ok(buscarOrden(ordenes, 'Tester! traeme la pelota de nuevo!', 'Tester'));

  const gente = [{ nombre: 'Beni', x: -0.9, y: 0.1 }, { nombre: 'Ana', x: 1, y: -0.2 }];
  assert.match(traerPelota({ dicho: 'llévale la pelota a Ana', gente, en: { x: -1.4, y: -0.3 } }).texto, /a Ana/);
  assert.equal(traerPelota({ dicho: 'tráeme la pelota', gente: [] }).accion, 'ninguna');
});

test('empujando la pelota, llega con ella hasta la persona esté donde esté', () => {
  const sitios = [[-0.9, 0.1], [-1.1, -0.5], [0.1, 0.9], [1, -0.2], [-0.2, -0.45], [-0.6, 0.9]];
  const fallos = [];
  for (const [x, y] of sitios) {
    const mundo = crearMundo('casa');
    ponerPersonas(mundo, [{ nombre: 'Beni', x, y }]);
    const sim = crearSim(mundo), juego = { hacia: { x, y } };
    let orden = { avance: 0, giro: 0 };
    for (let i = 0; i < 60 * 30 && !juego.fin; i++) {
      if (i % 3 === 0) orden = aPorLaPelota(sim, juego, null, { camara: true }, orden);
      paso(sim, orden, 1 / 60);
    }
    const p = mundo.pelotas[0];
    if (!juego.fin) fallos.push(`(${x}, ${y}): pelota a ${Math.hypot(p.x - x, p.y - y).toFixed(2)} m`);
  }
  assert.deepEqual(fallos, []);
});

test('dice el día y la hora de donde está quien pregunta', () => {
  assert.equal(pideFecha('yo bien, pero no sé que dia es hoy'), 'dia');
  assert.equal(pideFecha('¿qué hora es?'), 'hora');
  assert.equal(pideFecha('¿qué día es tu cumpleaños?'), null);
  const ahora = new Date('2027-01-01T12:42:00Z');
  assert.equal(decirFecha('dia', 'Europe/Madrid', ahora), 'Hoy es viernes, 1 de enero de 2027.');
  assert.equal(decirFecha('hora', 'Europe/Madrid', ahora), 'Son las 13:42.');
  assert.equal(decirFecha('hora', 'America/Mexico_City', ahora), 'Son las 6:42.');
  assert.equal(decirFecha('hora', 'no-existe', ahora), 'Son las 13:42.');
});

test('«búscalo» va a por lo que se preguntó antes', () => {
  for (const frase of ['puedes buscarlo en internet?', 'Tester, búscalo', 'vale, búscalo en internet por favor']) assert.ok(pideBuscarLoDicho(frase, 'Tester'), frase);
  for (const frase of ['busca volcanes', 'volcanes, búscalo en internet', 'voy a buscarlo luego']) assert.ok(!pideBuscarLoDicho(frase, 'Tester'), frase);
  assert.equal(temaAnterior(['puedes buscarlo?', 'no sé cuánto mide la torre Eiffel'], 'Tester'), 'cuánto mide la torre Eiffel');
  assert.equal(temaAnterior(['¿cómo se hace una tortilla?'], 'Tester'), 'cómo se hace una tortilla');
  assert.equal(temaAnterior(['vale!', 'Hola Tester, como vas?'], 'Tester'), null);
});
