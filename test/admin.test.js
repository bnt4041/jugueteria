import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearAjustesIa } from '../server/ajustes-ia.js';
import { crearCerebro } from '../server/cerebro/index.js';
import { crearOllama, instrucciones } from '../server/cerebro/ollama.js';
import { nuevaFicha } from '../server/caracter.js';

const ADMIN = 'jefa@example.com';
const ANA = 'ana@example.com';

async function abrir(t, cerebro = crearCerebro()) {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const ajustes = crearAjustesIa(datos);
  const app = crearApp({ datos, cerebro, ajustes, admin: ADMIN });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const pedir = async (correo, ruta, cuerpo, method = cuerpo ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, {
      method,
      headers: { 'x-forwarded-email': correo, ...(cuerpo && { 'content-type': 'application/json' }) },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { estado: r.status, v: await r.json() };
  };
  return { pedir, datos };
}

test('la zona de administración es solo del administrador', async (t) => {
  const { pedir } = await abrir(t);
  const bot = (await pedir(ADMIN, 'bots', { nombre: 'Uno', usuarios: ANA })).v;
  for (const [ruta, cuerpo] of [['admin/ia'], ['admin/registros'], [`admin/lee/${bot.id}`], ['admin/ia', { temperatura: 1 }], ['admin/modelo', { nombre: 'x' }], ['admin/importar', { archivos: {} }]]) {
    assert.equal((await pedir(ANA, ruta, cuerpo)).estado, 403, ruta);
  }
});

test('lo que se configura de la IA se guarda, se valida y llega a lo que lee el modelo', async (t) => {
  const { pedir, datos } = await abrir(t);
  const bot = (await pedir(ADMIN, 'bots', { nombre: 'Uno' })).v;
  const antes = (await pedir(ADMIN, `admin/lee/${bot.id}`)).v.texto;
  assert.doesNotMatch(antes, /Lo que saben todos/);

  const guardado = await pedir(ADMIN, 'admin/ia', { instrucciones: 'Somos un taller.', reglas: 'No mientas.\n\n', temperatura: 0.3 });
  assert.equal(guardado.estado, 200);
  assert.deepEqual(guardado.v.ajustes.reglas, ['No mientas.']);
  const despues = (await pedir(ADMIN, `admin/lee/${bot.id}`)).v.texto;
  assert.match(despues, /- No mientas\./);
  assert.match(despues, /Lo que saben todos los robots de la Juguetería:\nSomos un taller\./);
  assert.equal(crearAjustesIa(datos).actuales().temperatura, 0.3);

  assert.equal((await pedir(ADMIN, 'admin/ia', { temperatura: 9 })).estado, 400);
  assert.equal((await pedir(ADMIN, 'admin/ia', { modelo: 'otro.sitio/x/y' })).estado, 400);
  assert.equal((await pedir(ADMIN, 'admin/modelo', { nombre: 'otro.sitio/alguien/algo' })).estado, 400);
});

test('el número de recuerdos se respeta, también si es cero', () => {
  const ficha = nuevaFicha({ nombre: 'Uno' });
  ficha.recuerdos = [{ texto: 'la primera' }, { texto: 'la segunda' }];
  assert.match(instrucciones(ficha, { recuerdos: 1 }), /Lo que recuerdas:\n- la segunda/);
  assert.match(instrucciones(ficha, { recuerdos: 0 }), /Lo que recuerdas:\n- \(nada\)/);
});

test('el modelo elegido manda, y al cambiarlo se suelta el anterior', async (t) => {
  const soltados = [];
  let ajustes;
  const pedirOllama = async (url, opciones) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'uno:1b', size: 1e9 }, { name: 'dos:3b', size: 3e9 }] });
    if (url.endsWith('/api/generate')) soltados.push(JSON.parse(opciones.body).model);
    return Response.json({ message: { content: '{"texto":"hola"}' } });
  };
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  t.after(() => rm(datos, { recursive: true, force: true }));
  ajustes = crearAjustesIa(datos);
  const cerebro = crearCerebro({ ollama: crearOllama({ pedir: pedirOllama, ajustes: ajustes.actuales }) });
  const app = crearApp({ datos, cerebro, ajustes });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(() => app.close());
  const r = await fetch(`http://127.0.0.1:${app.address().port}/api/admin/ia`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ modelo: 'dos:3b' }),
  });
  const v = await r.json();
  assert.equal(v.cerebro.modelo, 'dos:3b');
  assert.deepEqual(v.modelos, [{ nombre: 'uno:1b', gb: 1 }, { nombre: 'dos:3b', gb: 3 }]);
  assert.deepEqual(soltados, ['uno:1b']);
});

test('los registros dicen quién hizo cada cosa', async (t) => {
  const { pedir } = await abrir(t);
  const bot = (await pedir(ADMIN, 'bots', { nombre: 'Uno', usuarios: ANA })).v;
  // A la vez, para que no se crucen quién es quién.
  await Promise.all([
    pedir(ANA, `bots/${bot.id}/hablar`, { texto: 'hola soy ana' }),
    pedir(ADMIN, `bots/${bot.id}/hablar`, { texto: 'hola soy la jefa' }),
    pedir(ANA, `bots/${bot.id}/ensenar`, { texto: 'A Ana le gustan los gatos' }),
  ]);
  const { entradas, personas } = (await pedir(ADMIN, 'admin/registros')).v;
  const de = (texto) => entradas.find((e) => e.entrada === texto || e.ensenanza === texto);
  assert.equal(de('hola soy ana').usuario, ANA);
  assert.equal(de('hola soy la jefa').usuario, ADMIN);
  assert.equal(de('A Ana le gustan los gatos').usuario, ANA);
  assert.equal(de('hola soy ana').bot, bot.id);
  const ana = personas.find((p) => p.correo === ANA);
  assert.deepEqual(ana.bots, ['Uno']);
  assert.ok(ana.desde && ana.ultima);
});

test('se puede traer un bot entrenado en otra parte', async (t) => {
  const { pedir } = await abrir(t);
  const ficha = { ...nuevaFicha({ nombre: 'Tester' }), id: 'abc12345', usuarios: ['de-fuera@example.com'] };
  ficha.recuerdos = [{ id: 'r1', texto: 'La abuela se llama Carmen', origen: 'vivido', fecha: ficha.creado }];
  const archivos = {
    'ficha.json': JSON.stringify(ficha),
    'diario.jsonl': '{"fecha":"2026-12-25T10:00:00.000Z","entrada":"hola","respuesta":"¡Hola!"}\nesto no es nada\n',
    'biblioteca.json': '[]',
  };
  assert.deepEqual((await pedir(ADMIN, 'admin/importar', { archivos })).v, { id: 'abc12345', nombre: 'Tester' });
  const traido = (await pedir(ADMIN, 'bots/abc12345')).v;
  assert.equal(traido.recuerdos[0].texto, 'La abuela se llama Carmen');
  assert.equal(traido.diseno, 'tester');
  assert.deepEqual(traido.usuarios, []);
  assert.equal((await pedir(ADMIN, 'admin/registros')).v.entradas.length, 1);

  // Si ya está, no se pisa sin decirlo, y al reemplazarlo se conserva quién lo usa.
  await pedir(ADMIN, 'bots/abc12345', { usuarios: ANA }, 'PUT');
  assert.deepEqual((await pedir(ADMIN, 'admin/importar', { archivos })).v, { repetido: 'Tester' });
  await pedir(ADMIN, 'admin/importar', { archivos, reemplazar: true });
  assert.deepEqual((await pedir(ADMIN, 'bots/abc12345')).v.usuarios, [ANA]);

  for (const malo of [{}, { 'ficha.json': 'no' }, { 'ficha.json': '{"id":"../fuera","nombre":"x"}' }, { 'ficha.json': JSON.stringify({ ...ficha, recuerdos: 'muchos' }) }, { ...archivos, 'vista.json': '{}' }]) {
    assert.equal((await pedir(ADMIN, 'admin/importar', { archivos: malo })).estado, 400, JSON.stringify(malo).slice(0, 60));
  }
});

test('descargar otro modelo no cambia quién contesta', async () => {
  const ollama = crearOllama({ pedir: async () => Response.json({ models: [{ name: 'nuevo:3b' }, { name: 'qwen3.5:2b' }, { name: 'llama3.2:latest' }] }) });
  assert.equal(await ollama.detectar(), 'llama3.2:latest');
});
