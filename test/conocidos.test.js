import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../server/caracter.js';
import { aprender, loQueEnsenan, nombreSuelto, olvidarVisto, pideGuardarCara, pideMirar, reconocer, senalar } from '../server/conocidos.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';

const v = (...n) => { const largo = Math.hypot(...n); return n.map((x) => x / largo); };
const cara = (rasgos) => ({ rasgos, caja: [0, 0, 1, 1] });

test('entiende cuándo le enseñan algo y cuándo solo hablan', () => {
  assert.deepEqual(loQueEnsenan('Mira, esto es mi taza.'), { nombre: 'mi taza', tipo: 'cosa' });
  assert.deepEqual(loQueEnsenan('este es papá'), { nombre: 'papá', tipo: null });
  assert.deepEqual(loQueEnsenan('Te presento a Carmen'), { nombre: 'Carmen', tipo: 'persona' });
  assert.deepEqual(loQueEnsenan('Me llamo Ana'), { nombre: 'Ana', tipo: 'persona' });
  for (const frase of ['soy feliz', 'esto es muy divertido', '¿esto es una taza?', 'ponte debajo de la mesa']) {
    assert.equal(loQueEnsenan(frase), null, frase);
  }
});

test('sabe cuándo hay que mirar para contestar', () => {
  for (const frase of ['¿Qué es esto?', '¿Quién soy?', 'mira', '¿qué ves?', '¿de qué color es?']) assert.equal(pideMirar(frase), true, frase);
  for (const frase of ['¿qué es un volcán?', 've a la pelota', 'me gusta este juego']) assert.equal(pideMirar(frase), false, frase);
});

test('reconoce a quien le han presentado y lo olvida si se lo piden', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  let muestras = [];
  const ana = { caras: [cara(v(1, 0, 0))], cosa: v(0, 1, 0) };
  ({ muestras } = aprender(ficha, muestras, { nombre: 'Ana', tipo: 'persona' }, ana));
  ({ muestras } = aprender(ficha, muestras, { nombre: 'mi taza', tipo: 'cosa' }, { caras: [], cosa: v(0, 0, 1) }));
  ({ muestras } = aprender(ficha, muestras, { nombre: 'ana', tipo: 'persona' }, { caras: [cara(v(1, 0.2, 0))], cosa: v(0, 1, 0) }));
  assert.equal(ficha.vistos.length, 2);
  assert.equal(ficha.vistos[0].fotos, 2);

  const r = reconocer(ficha, muestras, { caras: [cara(v(1, 0.1, 0)), cara(v(0, 1, 0))], cosa: v(0, 0.1, 1) });
  assert.deepEqual(r.personas, ['Ana']);
  assert.equal(r.desconocidos, 1);
  assert.equal(r.cosa.nombre, 'mi taza');
  assert.equal(reconocer(ficha, muestras, { caras: [], cosa: v(1, 0, 0) }).cosa, null);
  assert.throws(() => aprender(ficha, muestras, { nombre: 'Luis', tipo: 'persona' }, { caras: [], cosa: v(1, 0, 0) }), c.Invalido);

  muestras = olvidarVisto(ficha, muestras, ficha.vistos[0].id);
  assert.equal(muestras.length, 1);
  assert.deepEqual(reconocer(ficha, muestras, ana).personas, []);
});

test('señala cada cara con su nombre, si la conoce', () => {
  const ficha = { vistos: [{ id: 'a', nombre: 'Ana', tipo: 'persona' }] };
  const muestras = [{ de: 'a', rasgos: [1, 0] }];
  const mirada = { caras: [{ caja: [0, 0, 0.2, 0.2], rasgos: [1, 0] }, { caja: [0.5, 0, 0.2, 0.2], rasgos: [0, 1] }], cosa: [0, 1] };
  assert.deepEqual(senalar(ficha, muestras, mirada), {
    caras: [{ caja: [0, 0, 0.2, 0.2], nombre: 'Ana' }, { caja: [0.5, 0, 0.2, 0.2], nombre: null }],
    cosa: null,
  });
});

test('entiende que le piden guardar una cara', () => {
  assert.deepEqual(pideGuardarCara('Quiero decir que guardes mi cara para saber quién soy.'), { nombre: null });
  assert.deepEqual(pideGuardarCara('¡Guarda la soy Bení!'), { nombre: 'Bení' });
  assert.deepEqual(pideGuardarCara('¿Puedes grabar mi cara para saber siempre que soy yo?'), { nombre: null });
  assert.deepEqual(pideGuardarCara('Quédate con mi cara'), { nombre: null });
  assert.deepEqual(pideGuardarCara('Guarda la cara de Ana'), { nombre: 'Ana' });
  for (const frase of ['no guardes mi cara', 'guarda la pelota', 'recuerda que soy feliz', 'me gusta tu cara']) {
    assert.equal(pideGuardarCara(frase), null, frase);
  }
  assert.deepEqual(loQueEnsenan('Yo soy Benny.'), { nombre: 'Benny', tipo: 'persona' });
  assert.equal(nombreSuelto('Beni.'), 'Beni');
  assert.equal(nombreSuelto('Sí, es Ana'), 'Ana');
  for (const frase of ['Si', 'Vale.', '¿Beni?', 'ya sabe quince hoy', 'Tester']) assert.equal(nombreSuelto(frase, 'Tester'), null, frase);
});

test('API: en videollamada pide el nombre y guarda la cara con la contestación', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  let caras = [cara(v(1, 0, 0))];
  let descritas = 0;
  let descrita;
  const vista = { mirar: async () => ({ caras, cosa: v(0, 1, 0) }), describir: async (foto) => { descritas++; descrita = foto; return null; }, estado: async () => ({}) };
  const app = crearApp({ datos, cerebro: crearCerebro(), vista });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.closeAllConnections();
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  const enviar = async (ruta, cuerpo) =>
    (await fetch(base + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

  const { id } = await enviar('/api/bots', { nombre: 'Tester' });
  const decir = async (texto) => {
    const ficha = await enviar(`/api/bots/${id}/hablar`, { texto, foto: 'AAAA' });
    return { ficha, dijo: ficha.charla.at(-1).texto };
  };

  assert.match((await decir('¿Sabes quién soy?')).dijo, /Quién es/);
  assert.equal(descritas, 0, 'para saber quién es no hace falta describir la foto');
  assert.match((await decir('Guarda mi cara')).dijo, /Cómo te llamas/);
  caras = [];
  assert.match((await decir('Beni.')).dijo, /No veo ninguna cara/);
  caras = [cara(v(1, 0, 0))];
  const { ficha, dijo } = await decir('Beni.');
  assert.match(dijo, /Encantado, Beni/);
  assert.deepEqual(ficha.vistos.map((x) => x.nombre), ['Beni']);
  assert.match((await decir('¿Quién soy?')).dijo, /Veo a Beni/);
  caras = [];
  await enviar(`/api/bots/${id}/hablar`, { texto: '¿Qué ves?', foto: 'AAAA', chica: 'BBBB' });
  assert.equal(descrita, 'BBBB', 'para describir va la foto pequeña');
});

test('API: el oído recibe como pista el nombre del bot y de quienes conoce', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  let pista;
  const voz = { transcribir: async (_, p) => { pista = p; return 'hola'; }, estado: async () => ({}) };
  const vista = { mirar: async () => ({ caras: [cara(v(1, 0, 0))], cosa: v(0, 1, 0) }), estado: async () => ({}) };
  const app = crearApp({ datos, cerebro: crearCerebro(), voz, vista });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.closeAllConnections();
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  const enviar = async (ruta, cuerpo, tipo = 'application/json') =>
    (await fetch(base + ruta, { method: 'POST', headers: { 'content-type': tipo }, body: cuerpo })).json();

  const { id } = await enviar('/api/bots', JSON.stringify({ nombre: 'Tester' }));
  await enviar(`/api/bots/${id}/mirar`, JSON.stringify({ foto: 'AAAA', ensenar: { nombre: 'Beni', tipo: 'persona' } }));
  assert.deepEqual(await enviar(`/api/oir?bot=${id}`, 'x', 'audio/webm'), { texto: 'hola' });
  assert.equal(pista, 'Conversación con Tester. Están Beni.');
  await enviar('/api/oir?bot=no-existe', 'x', 'audio/webm');
  assert.equal(pista, undefined);
});

test('al apuntar un nombre escrito se queda solo con el nombre', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  const { visto } = aprender(ficha, [], { nombre: 'me llamo Ana.', tipo: 'persona' }, { caras: [cara(v(1, 0, 0))], cosa: v(0, 1, 0) });
  assert.equal(visto.nombre, 'Ana');
});
