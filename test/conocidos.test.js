import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../server/caracter.js';
import { aprender, loQueEnsenan, olvidarVisto, pideMirar, reconocer, senalar } from '../server/conocidos.js';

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
