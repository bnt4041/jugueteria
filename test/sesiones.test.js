import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';
import { borradores, ejemplosPara, ordenCompartida, sinNombres } from '../server/sesiones.js';

const ficha = { id: 'x', nombre: 'Tester', vistos: [], cuerpo: { ruedas: true } };
const turno = (extra) => ({ id: 't', dicho: 'hola', respondido: 'Hola.', accion: 'ninguna', cerebro: 'qwen', nota: 'bien', ...extra });
const de = (...turnos) => borradores(ficha, { id: 's', objetivo: 'Jugar con Beni', turnos, nombres: ['Beni'] });

test('las recetas salen sin nombres de personas y con el del robot como hueco', () => {
  assert.equal(sinNombres('¡Hola Beni! ¿Qué tal, Beni?', ['Beni']), '¡Hola! ¿Qué tal?');
  assert.equal(sinNombres('Tester, Ana está aquí', ['Ana'], 'Tester'), '{nombre} está aquí');
  assert.equal(sinNombres('me gustan las bananas', ['Ana']), 'me gustan las bananas');
  const [r] = de(turno({ dicho: 'soy Beni, ¿qué tal Tester?', respondido: '¡Muy bien, Beni!' }));
  assert.deepEqual([r.frases[0], r.respuesta, r.de.objetivo], ['soy, ¿qué tal {nombre}?', '¡Muy bien!', 'Jugar con']);
});

test('cada marca da su clase de receta, y lo de serie no da ninguna', () => {
  const mal = (debia) => de(turno({ nota: 'mal', debia }))[0];
  assert.equal(mal({ tipo: 'accion', accion: 'traer_pelota' }).tipo, 'orden');
  assert.equal(mal({ tipo: 'respuesta', texto: 'Buenas' }).tipo, 'ejemplo');
  assert.equal(mal({ tipo: 'nosabe', texto: 'que salte' }).tipo, 'pendiente');
  assert.equal(mal(undefined).tipo, 'pendiente');
  assert.equal(de(turno({ nota: 'ruido' }), turno({ nota: null })).length, 0);
  assert.equal(de(turno({ cerebro: 'ordenes', accion: 'traer_pelota', deSerie: true })).length, 0);
  assert.equal(de(turno({ cerebro: 'vista' })).length, 0);
  assert.equal(de(turno({ cerebro: 'ordenes', accion: 'bailar', ensenada: true }))[0].tipo, 'orden');
});

test('las recetas se aplican según la frase y el cuerpo de cada robot', () => {
  const recetas = [
    { id: 'o', tipo: 'orden', frases: ['haz la croqueta'], accion: 'girar', respuesta: '' },
    { id: 'e', tipo: 'ejemplo', frases: ['qué tal has dormido'], respuesta: 'Como un tronco, {nombre} siempre duerme bien.' },
  ];
  assert.equal(ordenCompartida(recetas, '¡Tester, haz la croqueta!', ficha, 'casa').receta, 'o');
  assert.equal(ordenCompartida(recetas, 'haz la croqueta', { ...ficha, cuerpo: { ruedas: false } }, 'casa'), null);
  assert.match(ejemplosPara(recetas, 'oye, ¿qué tal has dormido?', ficha)[0].respuesta, /Tester/);
  assert.equal(ejemplosPara(recetas, '¿qué hora es?', ficha).length, 0);
});

test('de la sesión de un robot sale una receta que, ya revisada, usa otro', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const pedir = async (ruta, cuerpo) => {
    const r = await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, cuerpo && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
    return { estado: r.status, v: await r.json() };
  };
  const uno = (await pedir('bots', { nombre: 'Uno' })).v.id, dos = (await pedir('bots', { nombre: 'Dos' })).v.id;

  await pedir(`bots/${uno}/sesion`, { empezar: 'Dar volteretas' });
  assert.equal((await pedir(`bots/${uno}/sesion`, { empezar: 'otra' })).estado, 400);
  let bot = (await pedir(`bots/${uno}/hablar`, { texto: 'haz la croqueta', gente: [{ nombre: 'Beni', x: 0, y: 0 }] })).v;
  const [dicho] = bot.sesion.turnos;
  assert.equal(dicho.dicho, 'haz la croqueta');
  bot = (await pedir(`bots/${uno}/marcar`, { turno: dicho.id, nota: 'mal', debia: { tipo: 'accion', accion: 'girar' } })).v;
  assert.equal(bot.sesion.turnos[0].nota, 'mal');
  bot = (await pedir(`bots/${uno}/sesion`, { terminar: true })).v;
  assert.equal(bot.sesion, undefined);
  assert.equal((await pedir(`bots/${uno}/sesiones`)).v.sesiones[0].objetivo, 'Dar volteretas');

  const [receta] = (await pedir('admin/recetas')).v.recetas;
  assert.deepEqual([receta.estado, receta.accion], ['borrador', 'girar']);
  // En borrador no la usa nadie.
  assert.notEqual((await pedir(`bots/${dos}/hablar`, { texto: 'haz la croqueta' })).v.charla.at(-1).accion, 'girar');

  assert.equal((await pedir(`admin/recetas/${receta.id}`, { frases: ['Beni, haz la croqueta'], estado: 'aprobada' })).estado, 400);
  assert.equal((await pedir(`admin/recetas/${receta.id}`, { estado: 'aprobada' })).estado, 200);
  const ultimo = (await pedir(`bots/${dos}/hablar`, { texto: 'Dos, haz la croqueta' })).v.charla.at(-1);
  assert.deepEqual([ultimo.accion, ultimo.receta], ['girar', receta.id]);

  // Volver a marcar una sesión cerrada no pisa lo ya compartido, y borrarla no lo quita.
  await pedir(`bots/${uno}/marcar`, { sesion: dicho && (await pedir(`bots/${uno}/sesiones`)).v.sesiones[0].id, turno: dicho.id, nota: 'bien' });
  await pedir(`bots/${uno}/sesion`, { borrar: receta.de.sesion });
  assert.equal((await pedir(`bots/${uno}/sesiones`)).v.sesiones.length, 0);
  assert.deepEqual((await pedir('admin/recetas')).v.recetas.map((r) => r.estado), ['aprobada']);
});
