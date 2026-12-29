import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../web/simulador.js';
import * as c from '../server/caracter.js';
import { contarPractica, loQuePiden } from '../server/cuerpo.js';
import { validar } from '../server/escenarios.js';
import { buscarOrden, pideUnSitio, valeEn } from '../server/ordenes.js';
import { crearCerebro } from '../server/cerebro/index.js';

const rodar = (sim, orden, segundos) => { for (let i = 0; i < segundos * 60; i++) s.paso(sim, orden); return sim; };

test('anda recto a la velocidad de sus motores y gira sobre sí mismo', () => {
  const sim = rodar(s.crearSim(s.crearMundo('rampa')), { avance: 1, giro: 0 }, 0.8);
  assert.ok(Math.abs(sim.v - s.ROBOT.velocidad) < 0.02);
  assert.ok(Math.abs(sim.y) < 1e-6);
  const gira = rodar(s.crearSim(s.crearMundo('casa')), { avance: 0, giro: 1 }, 0.5);
  assert.ok(gira.rumbo > 0.5 && gira.recorrido < 0.01);
});

test('no atraviesa las paredes y cuenta un choque, no uno por instante', () => {
  const mundo = s.crearMundo('eslalon');
  mundo.solidos = mundo.solidos.slice(0, 4);
  const sim = rodar(s.crearSim(mundo), { avance: 1, giro: 0 }, 12);
  assert.ok(sim.x < mundo.ancho / 2 - 0.09);
  assert.equal(sim.choques, 1);
  assert.ok(Math.abs(sim.v) < 0.05);
});

test('un empujón lo tambalea, y solo dos seguidos lo tumban', () => {
  const uno = s.crearSim(s.crearMundo('casa'));
  s.empujar(uno, 1);
  let maximo = 0;
  for (let i = 0; i < 240; i++) { s.paso(uno, { avance: 0, giro: 0 }); maximo = Math.max(maximo, Math.abs(uno.balanceo)); }
  assert.ok(maximo > 0.1 && maximo < s.ROBOT.vuelcoLado);
  assert.deepEqual([uno.volcado, uno.balanceo], [false, 0]);
  const dos = s.crearSim(s.crearMundo('casa'));
  s.empujar(dos, 1); s.empujar(dos, 1);
  assert.ok(rodar(dos, { avance: 0, giro: 0 }, 2).volcado);
});

test('en la rampa sube, se inclina y vuelve al suelo', () => {
  const mundo = s.crearMundo('rampa');
  mundo.solidos = mundo.paredes.map((p) => ({ ...p, cos: 1, sen: 0, abarca: 9 }));
  const sim = s.crearSim(mundo);
  let alto = 0, inclina = 0;
  for (let i = 0; i < 60 * 12; i++) { s.paso(sim, { avance: 1, giro: 0 }); alto = Math.max(alto, sim.z); inclina = Math.max(inclina, sim.cabeceo); }
  assert.ok(alto > 0.095 && inclina > 0.12 && sim.z < 0.002);
});

test('sin cámara no ve; con ella, lo que tiene delante', () => {
  const sim = s.crearSim(s.crearMundo('casa'));
  assert.ok(s.mirar(sim, false).every((d) => d === s.VISTA));
  assert.ok(s.mirar(sim, true).some((d) => d < s.VISTA));
});

test('la misma semilla da el mismo mundo', () => {
  const cosas = (n) => JSON.stringify(s.crearMundo('sorpresa', n, { variar: true }).cosas);
  assert.equal(cosas(3), cosas(3));
  assert.notEqual(cosas(3), cosas(4));
});

test('entrenando aprende a no chocar en sitios que no ha visto', () => {
  const opciones = s.estilo({ timidez: 50, curiosidad: 50 });
  const curso = s.entrenar({ escenario: 'eslalon', rondas: 18, opciones });
  let r = curso.next();
  while (!r.done) r = curso.next();
  const antes = s.examinar('eslalon', null, opciones, { cuantos: 40 });
  const ahora = s.examinar('eslalon', r.value.pesos, opciones, { cuantos: 40 });
  assert.ok(antes.limpio < 20 && ahora.limpio > 70, `de ${antes.limpio} a ${ahora.limpio}`);
});

test('la ficha guarda lo entrenado, rechaza lo que no lo es y lo olvida', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  const pesos = Array(s.PESOS).fill(0.5);
  c.moverse(ficha, { escenario: 'rampa', pesos, antes: 4, limpio: 98, intentos: 3200 });
  assert.equal(ficha.movimiento.rampa.limpio, 98);
  for (const malo of [{ escenario: 'rampa', pesos: [1] }, { escenario: 'rampa', pesos: pesos.with(0, 'x') }, { escenario: '__proto__', pesos }]) {
    assert.throws(() => c.moverse(ficha, malo), c.Invalido);
  }
  c.moverse(ficha, { escenario: 'rampa', olvidar: true });
  assert.deepEqual(ficha.movimiento, {});
});

test('practicar se cuenta con palabras y deja un aprendizaje por aprobar', async () => {
  assert.equal(contarPractica({ escenario: 'rampa', llego: true, choques: 0 }), 'Practicando en «Rampa» has llegado a la meta sin chocar.');
  assert.match(contarPractica({ escenario: 'casa', llego: false, choques: 1 }), /no has conseguido.*un choque/);
  const entrada = { tipo: 'suceso', suceso: 'practica', texto: contarPractica({ escenario: 'rampa', choques: 2 }), bien: false };
  const r = await crearCerebro().responder({ ficha: c.nuevaFicha({ nombre: 'Pipo' }), entrada, acciones: ['ninguna'] });
  assert.equal(r.rasgoAprendido, 'timidez');
  assert.equal(r.accion, 'ninguna');
});

test('entiende que le piden la pelota o un sitio', () => {
  assert.equal(loQuePiden('ve hacia la pelota,por favor'), 'ir_pelota');
  assert.equal(loQuePiden('Juega con la pelota'), 'jugar_pelota');
  assert.equal(loQuePiden('Ve a la ventana'), 'ir_ventana');
  assert.equal(loQuePiden('Me gusta tu pelota'), null);
});

test('va hasta la pelota y, si juega, le da tres toques', () => {
  for (const quiere of [0, 3]) {
    const sim = s.crearSim(s.crearMundo('casa'));
    const juego = { quiere, toques: 0 };
    const antes = { ...sim.mundo.pelotas[0] };
    let orden = { avance: 0, giro: 0 };
    for (let i = 0; sim.tiempo < s.LIMITE && !juego.fin; i++) {
      if (i % 3 === 0) orden = s.aPorLaPelota(sim, juego, null, s.estilo(), orden);
      s.paso(sim, orden);
    }
    const p = sim.mundo.pelotas[0];
    assert.equal(juego.fin, true, `quiere ${quiere}: ${juego.toques} toques`);
    if (quiere) assert.ok(Math.hypot(p.x - antes.x, p.y - antes.y) > 0.3, 'la pelota se ha movido');
    else assert.ok(Math.hypot(p.x - antes.x, p.y - antes.y) < 0.02, 'no la golpea');
  }
});

test('lo enseñado se reconoce aunque se diga de otra manera, y la orden concreta gana', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  c.ensenarOrden(ficha, { frase: 'ponte debajo de la mesa', accion: 'ir_punto', punto: { x: 0.68, y: 0.55 } });
  const oye = (frase) => buscarOrden(ficha.ordenes, frase, 'Pipo')?.accion ?? null;
  assert.equal(oye('Pipo, pero muévete y ponte debajo de la mesa'), 'ir_punto');
  assert.equal(oye('muévete hacia la mesa'), null);
  assert.equal(oye('no te pongas debajo de la mesa'), null);
  assert.equal(oye('¿qué hay debajo de la mesa grande?'), null);
  c.ensenarOrden(ficha, { frase: 've a la mesa', accion: 'ir_ventana' });
  assert.equal(oye('muévete hacia la mesa'), 'ir_ventana');
  assert.equal(oye('ponte debajo de la mesa'), 'ir_punto');
  c.ensenarOrden(ficha, { frase: 'Ponte debajo de la mesa, por favor', accion: 'ninguna' });
  assert.equal(ficha.ordenes.length, 2);
  assert.equal(oye('ponte debajo de la mesa'), 'ninguna');
  assert.throws(() => c.ensenarOrden(ficha, { frase: 'vuela', accion: 'volar' }), c.Invalido);
  assert.equal(pideUnSitio('ponte debajo de la mesa'), true);
  assert.equal(pideUnSitio('vuelve a contármelo'), false);
});

test('llega a un sitio enseñado debajo de la mesa', () => {
  const mundo = s.crearMundo('casa');
  mundo.meta = { ...mundo.meta, x: 0.68, y: 0.55 };
  const sim = s.crearSim(mundo);
  const estado = {};
  let orden = { avance: 0, giro: 0 };
  for (let i = 0; sim.tiempo < s.LIMITE && !s.enMeta(sim); i++) {
    if (i % 3 === 0) orden = s.aPunto(sim, estado, null, s.estilo(), orden);
    s.paso(sim, orden);
  }
  assert.ok(s.enMeta(sim), `se queda en (${sim.x.toFixed(2)}, ${sim.y.toFixed(2)})`);
});

test('un sitio enseñado es del escenario donde se enseñó', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  c.ensenarOrden(ficha, { frase: 've al cubo azul', accion: 'ir_punto', escenario: 'obstaculos', punto: { x: 0.2, y: 1.45 } });
  c.ensenarOrden(ficha, { frase: 've al cubo azul', accion: 'ir_punto', punto: { x: 0.5, y: 0.5 } });
  const en = (escenario) => buscarOrden(ficha.ordenes.filter((o) => valeEn(o, escenario)), 've al cubo azul', 'Pipo')?.punto ?? null;
  assert.deepEqual(en('obstaculos'), { x: 0.2, y: 1.45 });
  assert.deepEqual(en('casa'), { x: 0.5, y: 0.5 });
  assert.equal(en('rampa'), null);
  assert.equal(valeEn({ accion: 'ir_puerta' }, 'obstaculos'), false);
  assert.equal(valeEn({ accion: 'pasear' }, 'obstaculos'), true);
});

test('un cuarto importado se valida y se puede recorrer', () => {
  const archivo = {
    jugueteria: 'escenario', version: 1, nombre: 'Salón', ancho: 4, fondo: 3,
    cosas: [{ tipo: 'caja', x: 0.5, y: 0.5, ancho: 0.8, fondo: 0.6, alto: 0.5, giro: 0, color: '#b42828', truco: 1 }],
    inicio: { x: -1.5, y: -1, rumbo: 0 }, meta: { x: 1.5, y: 1 },
  };
  const plano = validar(archivo);
  assert.equal(plano.cosas[0].truco, undefined);
  assert.throws(() => validar({ ...archivo, ancho: 90 }), c.Invalido);
  assert.throws(() => validar({ ...archivo, meta: { x: 9, y: 0 } }), c.Invalido);
  assert.throws(() => validar({ nombre: 'otra cosa' }), c.Invalido);
  s.registrarEscenario('mio_prueba', plano);
  s.crearMundo('mio_prueba', 3, { variar: true });
  const mundo = s.crearMundo('mio_prueba');
  assert.equal(mundo.ancho, 4);
  assert.equal(mundo.cosas[0].x, 0.5);
});
