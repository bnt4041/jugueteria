import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import * as c from '../server/caracter.js';
import { accionesPosibles, percibir } from '../server/cuerpo.js';
import { crearApp } from '../server/app.js';
import { crearCerebro, limpiar } from '../server/cerebro/index.js';
import { crearOllama } from '../server/cerebro/ollama.js';

const responderA = (ficha, texto, origen = 'vivido') => {
  c.anotar(ficha, { quien: 'persona', texto, origen });
  return c.anotar(ficha, { quien: 'bot', texto: 'respuesta', rasgo: 'humor', origen });
};

test('premiar mueve el rasgo, lo ensayado pesa la mitad y no se valora dos veces', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  const m = responderA(ficha, 'hola');
  c.valorar(ficha, m.id, 1);
  assert.equal(ficha.rasgos.humor, 52);
  assert.throws(() => c.valorar(ficha, m.id, 1), c.Invalido);
  c.valorar(ficha, responderA(ficha, 'ding', 'ensayo').id, 1);
  assert.equal(ficha.rasgos.humor, 53);
});

test('la experiencia no aleja un rasgo más del margen y se puede deshacer', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  for (let i = 0; i < 30; i++) c.valorar(ficha, responderA(ficha, 'x').id, 1);
  assert.equal(ficha.rasgos.humor, 50 + c.MARGEN);
  const ultimo = ficha.cambios.at(-1);
  c.deshacer(ficha, ultimo.id);
  assert.equal(ficha.rasgos.humor, 50 + c.MARGEN - ultimo.delta);
});

test('corregir con texto deja un recuerdo', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  c.valorar(ficha, responderA(ficha, 'buenas noches').id, -1, 'Que descanses');
  assert.equal(ficha.rasgos.humor, 48);
  assert.match(ficha.recuerdos[0].texto, /buenas noches.*Que descanses/);
});

test('lo que el bot cree aprender espera aprobación', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  c.proponer(ficha, { recuerdo: 'Le gusta la lluvia', rasgo: 'curiosidad', delta: 2, origen: 'vivido' });
  c.proponer(ficha, { recuerdo: 'le gusta la lluvia', origen: 'vivido' });
  assert.equal(ficha.pendientes.length, 1);
  assert.equal(ficha.recuerdos.length, 0);
  c.resolver(ficha, ficha.pendientes[0].id, true);
  assert.equal(ficha.recuerdos.length, 1);
  assert.equal(ficha.rasgos.curiosidad, 52);
});

test('el cuerpo limita lo que percibe y hace', () => {
  const sinNada = { ruedas: false, camara: false, microfono: false, altavoz: false, tacto: false };
  assert.deepEqual(accionesPosibles(sinNada), ['ninguna']);
  assert.equal(percibir(sinNada, 'puerta').percibe, false);
  assert.match(percibir({ ...sinNada, microfono: true }, 'visita').texto, /no puedes ver/);
});

test('la salida del cerebro se recorta a valores permitidos', () => {
  const r = limpiar({ texto: 'hola', emocion: 'furioso', accion: 'ir_puerta', rasgo: 'constructor' }, ['ninguna']);
  assert.deepEqual([r.emocion, r.accion, r.rasgo], ['tranquilo', 'ninguna', 'curiosidad']);
});

test('usa el modelo de Ollama y vuelve al básico si falla', async () => {
  let falla = false;
  const pedir = async (url, opciones) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'modelo:prueba' }] });
    if (falla) return new Response('', { status: 500 });
    const enviado = JSON.parse(opciones.body);
    assert.match(enviado.messages[0].content, /Eres Pipo/);
    return Response.json({ message: { content: JSON.stringify({ texto: 'Desde el modelo', emocion: 'alegre', accion: 'ninguna', rasgo: 'humor', aprendizaje: '' }) } });
  };
  const cerebro = crearCerebro({ ollama: crearOllama({ pedir }) });
  const contexto = { ficha: c.nuevaFicha({ nombre: 'Pipo' }), entrada: { tipo: 'charla', texto: 'hola' }, acciones: ['ninguna'] };
  assert.equal((await cerebro.responder(contexto)).texto, 'Desde el modelo');
  falla = true;
  const r = await cerebro.responder(contexto);
  assert.equal(r.cerebro, 'basico');
  assert.match(r.aviso, /no ha contestado/);
});

test('API: crear, hablar, ensayar y persistir', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.closeAllConnections();
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  const enviar = (ruta, cuerpo, method = 'POST') =>
    fetch(base + ruta, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });

  const ficha = await (await enviar('/api/bots', { nombre: 'Pipo' })).json();
  const ruta = `/api/bots/${ficha.id}`;

  // Dos peticiones a la vez no se pisan.
  await Promise.all([enviar(`${ruta}/hablar`, { texto: 'me gusta el mar' }), enviar(`${ruta}/ensenar`, { texto: 'La abuela se llama Carmen' })]);
  await enviar(ruta, { cuerpo: { microfono: false } }, 'PUT');
  await enviar(`${ruta}/suceso`, { suceso: 'puerta' });

  const final = await (await fetch(base + ruta)).json();
  assert.equal(final.recuerdos.length, 1);
  assert.equal(final.pendientes[0].recuerdo, 'A mi persona le gusta: el mar');
  assert.match(final.charla.at(-1).texto, /no se entera/);
  assert.match(await readFile(join(datos, 'bots', ficha.id, 'diario.jsonl'), 'utf8'), /me gusta el mar/);

  assert.equal((await enviar('/api/bots', { nombre: '  ' })).status, 400);
  assert.equal((await fetch(`${base}/api/bots/no-existe`)).status, 404);
  assert.equal((await fetch(`${base}/api/bots`, { method: 'POST', body: '{"nombre":"x"}' })).status, 400);

  const otroHost = await new Promise((ok) => {
    request(`${base}/api/bots`, { headers: { host: 'ejemplo.com' } }, (res) => ok(res.statusCode)).end();
  });
  assert.equal(otroHost, 403);
});
