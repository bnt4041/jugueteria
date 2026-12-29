import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';
import { color, inventario, mirarEntorno, montarEntorno } from '../server/entorno.js';
import { pideMirar } from '../server/conocidos.js';
import * as s from '../web/simulador.js';

const cuerpo = { camara: true, ruedas: true };
const oye = (dicho, escenario = 'casa', mas) => mirarEntorno({ dicho, escenario, cuerpo, ...mas });

test('cuenta y nombra lo que hay en cada escenario', () => {
  const texto = (dicho, escenario) => oye(dicho, escenario).fija?.texto;
  assert.equal(texto('cuenta cuantos cilindros hay', 'obstaculos'), 'Cuento 2 cilindros rojos.');
  assert.equal(texto('¿Cuántas cajas hay?', 'obstaculos'), 'Cuento 4 cajas: 2 verdes, una morada y una amarilla.');
  assert.equal(texto('cuántos conos hay', 'eslalon'), 'Cuento 5 conos naranjas.');
  assert.equal(texto('Tester, ¿hay una maceta?'), 'Sí, veo una maceta roja.');
  assert.equal(texto('hay algún sofá', 'obstaculos'), 'Aquí no veo ningún sofá.');
  assert.equal(texto('de qué color es el sofá'), 'El sofá es azul.');
  assert.match(texto('¿Qué hay en el cuarto?'), /sofá azul.*mesa marrón.*la puerta/);
  assert.equal(color('#808080'), 'gris');
  // Las cuatro patas son una mesa y las dos piezas, un sofá.
  const nombres = inventario(montarEntorno()).map((c) => c.que);
  assert.deepEqual([nombres.filter((n) => n === 'mesa').length, nombres.filter((n) => n === 'sofa').length], [1, 1]);
});

test('lo que no pregunta por el escenario se lo deja al modelo', () => {
  for (const dicho of ['¿qué hay de nuevo?', 'en mi casa hay una mesa enorme', 'ven, que te enseño una caja', 'ponte debajo de la mesa', 'busca información sobre las mesas', 'hola']) {
    assert.equal(oye(dicho).fija, undefined, dicho);
  }
  assert.match(oye('me gusta la mesa').nota, /sofá azul/);
  assert.equal(oye('me gusta la mesa', 'casa', { cuerpo: { ruedas: true } }).nota, undefined, 'sin cámara no ve');
  assert.match(oye('cuántas cajas hay', 'obstaculos', { cuerpo: { ruedas: true } }).fija.texto, /No tengo cámara/);
});

test('va a lo que le mandan, y el punto que elige se puede alcanzar', () => {
  assert.equal(oye('busca la puerta').fija.accion, 'ir_puerta');
  assert.match(oye('busca el sofá rojo').fija.texto, /No veo ningún sofá rojo; hay un sofá azul/);
  assert.equal(oye('ve a la mesa', 'casa', { cuerpo: { camara: true } }).fija.accion, 'ninguna', 'sin ruedas no va');
  const pedidos = [['casa', ['ve al sofá', 've a la mesa', 've a la maceta', 've al armario', 've al cubo']], ['obstaculos', ['busca la caja amarilla', 've al cilindro', 've a la caja morada']]];
  for (const [escenario, frases] of pedidos) {
    for (const dicho of frases) {
      const sim = s.crearSim(s.crearMundo(escenario));
      const { accion, punto } = oye(dicho, escenario, { en: sim.mundo.inicio }).fija;
      assert.equal(accion, 'ir_punto', dicho);
      sim.mundo.meta = { ...punto, radio: sim.mundo.meta.radio };
      let orden = { avance: 0, giro: 0 };
      const estado = {};
      for (let i = 0; i < 60 * 30 && !s.enMeta(sim); i++) {
        if (i % 3 === 0) orden = s.aPunto(sim, estado, null, { camara: true }, orden);
        s.paso(sim, orden);
      }
      assert.ok(s.enMeta(sim) && !sim.choques, `${escenario}: ${dicho}`);
    }
  }
});

test('hablando en el Aula contesta por lo que ve y manda el movimiento', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = async (ruta, cosas) => (await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cosas) })).json();
  const { id } = await enviar('bots', { nombre: 'Pipo' });
  const decir = (texto) => enviar(`bots/${id}/hablar`, { texto, escenario: 'obstaculos', semilla: 0, en: { x: -1.2, y: -1.2 } });

  let ficha = await decir('cuenta cuántos cilindros hay');
  assert.equal(ficha.charla.at(-1).texto, 'Cuento 2 cilindros rojos.');
  ficha = await decir('busca la caja amarilla');
  assert.equal(ficha.charla.at(-1).accion, 'ir_punto');
  assert.ok(Number.isFinite(ficha.charla.at(-1).punto.x));
});

test('cuenta aunque se lo pidan de otra forma, repasa si duda y se da una vuelta', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = async (ruta, cosas) => (await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cosas) })).json();
  const { id } = await enviar('bots', { nombre: 'Pipo' });
  const decir = async (texto) => (await enviar(`bots/${id}/hablar`, { texto, escenario: 'rampa' })).charla.at(-1);

  assert.equal((await decir('cuenta de nuevo los cilindros')).texto, 'Cuento 2 cilindros: uno naranja y uno rojo.');
  assert.equal((await decir('seguro? revisa')).texto, 'Lo he vuelto a mirar. Cuento 2 cilindros: uno naranja y uno rojo.');
  // El color teja vale por naranja y por rojo.
  assert.equal((await decir('cuenta cuantos objetos naranjas hay')).texto, 'Cuento 2 cilindros naranjas.');
  assert.equal((await decir('cuántos rojos hay')).texto, 'Solo uno: veo un cilindro rojo.');
  const vuelta = await decir('muevete por todo el espacio y revisa de nuevo cuantos objetos naranjas hay');
  assert.deepEqual([vuelta.texto, vuelta.accion], ['¡Voy a dar una vuelta! Cuento 2 cilindros naranjas.', 'pasear']);
  const paseo = await decir('recorre el cuarto');
  assert.deepEqual([paseo.texto, paseo.accion], ['¡Voy a dar una vuelta!', 'pasear']);
  assert.ok(!(await decir('cuéntame cosas')).texto.startsWith('Veo'));
});

test('no se inventa cuántos dedos le enseñan', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = async (ruta, cosas) => (await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cosas) })).json();
  const { id } = await enviar('bots', { nombre: 'Pipo' });
  // Con foto, como en la videollamada: no llega a mirarla porque no sabría qué contestar.
  const decir = async (texto) => (await enviar(`bots/${id}/hablar`, { texto, foto: 'AAAA' })).charla.at(-1).texto;

  for (const dicho of ['¿Cuántos dedos hay en la pantalla?', 'Seguro, mirarlo bien.', 'y no ve dos dedos', 'cuántos dedos tengo']) {
    assert.match(await decir(dicho), /no sé contar dedos/, dicho);
  }
  assert.doesNotMatch(await decir('me duele un dedo'), /contar dedos/);
  assert.ok(pideMirar('hay dos que ves en tu cámara cuántos de dos hay'));
  assert.ok(pideMirar('cuántos gatos hay en la pantalla'));
});
