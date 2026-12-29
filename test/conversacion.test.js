import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as c from '../server/caracter.js';
import { pideAjuste, reaccion } from '../server/ajustes.js';
import { confirma, propuesta } from '../server/interpretar.js';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';
import { crearOllama } from '../server/cerebro/ollama.js';
import { detector, esEco, mandaCallar } from '../web/oido.js';

test('reconoce lo que le piden ajustar y deja en paz la conversación corriente', () => {
  const pide = (frase) => pideAjuste(frase, 'Tester');
  assert.deepEqual(pide('Tester, habla más despacio, por favor'), { tipo: 'tono', signo: -1 });
  assert.deepEqual(pide('¿Puedes hablar un poco más agudo?'), { tipo: 'tono', signo: 1 });
  assert.deepEqual(pide('pon otra voz'), { tipo: 'otraVoz' });
  assert.deepEqual(pide('Sé más breve'), { tipo: 'largo', breve: true });
  assert.deepEqual(pide('explícate mejor'), { tipo: 'largo', breve: false });
  assert.deepEqual(pide('sé menos tímido'), { tipo: 'rasgo', rasgo: 'timidez', signo: -1 });
  assert.deepEqual(pide('quiero que seas más serio'), { tipo: 'rasgo', rasgo: 'humor', signo: -1 });
  assert.deepEqual(pide('Muy bien, Tester'), { tipo: 'valorar', signo: 1 });
  assert.deepEqual(pide('No, mejor di «buenos días»'), { tipo: 'valorar', signo: -1, correccion: 'buenos días' });
  assert.deepEqual(pide('A partir de ahora háblame de tú'), { tipo: 'regla', texto: 'háblame de tú' });
  assert.deepEqual(pide('llámame Beni'), { tipo: 'nombre', nombre: 'Beni' });
  assert.deepEqual(pide('deshaz eso'), { tipo: 'deshacer' });
  for (const charla of ['qué bien que hayas venido', 'me gusta el mar', 'habla de los pulpos', 'muy bien, ¿y tú qué tal?', 've a la puerta', 'no me gusta la sopa']) {
    assert.equal(pide(charla), null, charla);
  }
  assert.equal(reaccion('jajaja qué bueno'), 'humor');
  assert.equal(reaccion('te quiero mucho'), 'carino');
  assert.equal(reaccion('te quiero enseñar una cosa'), null);
});

test('lo ajustado hablando se anuncia y se deshace', () => {
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  const reglas = [...ficha.reglas];
  assert.match(c.ajustar(ficha, { tipo: 'tono', signo: -1 }), /grave/);
  assert.equal(ficha.voz.tono, 1.05);
  c.ajustar(ficha, { tipo: 'rasgo', rasgo: 'humor', signo: 1 });
  assert.equal(ficha.rasgos.humor, 60);
  assert.equal(ficha.base.humor, 60);
  c.ajustar(ficha, { tipo: 'largo', breve: true });
  c.ajustar(ficha, { tipo: 'largo', breve: false });
  assert.equal(ficha.reglas.length, reglas.length + 1, 'breve y con detalle no conviven');
  c.ajustar(ficha, { tipo: 'nombre', nombre: 'Beni' });
  for (let i = 0; i < 5; i++) c.ajustar(ficha, { tipo: 'deshacer' });
  assert.deepEqual([ficha.voz.tono, ficha.base.humor, ficha.rasgos.humor, ficha.recuerdos.length], [1.15, 50, 50, 0]);
  assert.deepEqual(ficha.reglas, reglas);
  assert.equal(c.ajustar(ficha, { tipo: 'deshacer' }), 'No he cambiado nada todavía.');
});

test('hablando: se premia, se corrige en dos frases y reírse le cambia', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = async (ruta, cuerpo) => (await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();
  const { id } = await enviar('bots', { nombre: 'Pipo' });
  const decir = (texto) => enviar(`bots/${id}/hablar`, { texto });

  await decir('hola');
  let ficha = await decir('eso está mal');
  assert.match(ficha.charla.at(-1).texto, /mejor di/);
  assert.equal(ficha.charla.at(-1).vista, true);
  ficha = await decir('mejor di buenos días');
  assert.match(ficha.recuerdos.at(-1).texto, /«hola».*«buenos días»/);
  const antes = ficha.rasgos.humor;
  ficha = await decir('jajaja');
  assert.equal(ficha.rasgos.humor, antes + 2);
  ficha = await decir('habla más agudo');
  assert.equal(ficha.voz.tono, 1.25);
  assert.equal((await fetch(`http://127.0.0.1:${app.address().port}/oido.js`)).status, 200);
});

test('al cortarle deja de generar y se queda con lo que llevaba dicho', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  // Un modelo que suelta media respuesta y se queda pensando hasta que le cortan.
  const pedir = async (url, opciones) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'modelo:prueba' }] });
    if (!JSON.parse(opciones.body).stream) return Response.json({ message: { content: '{}' } });
    return new Response(new ReadableStream({
      start(flujo) {
        flujo.enqueue(new TextEncoder().encode(`${JSON.stringify({ message: { content: '{"texto":"El mar es grande. Y ade' } })}\n`));
        opciones.signal.addEventListener('abort', () => flujo.error(opciones.signal.reason));
      },
    }));
  };
  const app = crearApp({ datos, cerebro: crearCerebro({ ollama: crearOllama({ pedir }) }) });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = (ruta, cuerpo, cabeceras) => fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo) });
  const { id } = await (await enviar('bots', { nombre: 'Pipo' })).json();

  const r = await enviar(`bots/${id}/hablar`, { texto: 'cómo es el mar' }, { accept: 'application/x-ndjson' });
  const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let todo = (await lector.read()).value;
  await enviar(`bots/${id}/callar`, {});
  for (let parte = await lector.read(); !parte.done; parte = await lector.read()) todo += parte.value;
  const { fin } = JSON.parse(todo.trim().split('\n').at(-1));
  assert.equal(fin.charla.at(-1).texto, 'El mar es grande. Y ade…');
});

/** Pasa niveles de sonido por el detector, uno cada 100 ms, y apunta lo que va decidiendo. */
function oir(tramos) {
  const oreja = detector(0);
  const dicho = [];
  let ahora = 0;
  for (const [nivel, veces, bot] of tramos) {
    for (let i = 0; i < veces; i++) {
      const que = oreja.paso(nivel, (ahora += 100), bot);
      if (que !== 'sigue' && que !== 'renueva') dicho.push([que, ahora]);
      if (que === 'fin' || que === 'nadie') return dicho;
    }
  }
  return dicho;
}

test('se le puede cortar hablando, pero no con un golpe ni con el resto de su eco', () => {
  const callado = 0.004;
  assert.deepEqual(oir([[callado, 5], [0.1, 8], [callado, 30]]).map(([q]) => q), ['fin']);
  assert.deepEqual(oir([[callado, 200]]).map(([q]) => q), ['nadie']);
  assert.deepEqual(oir([[0.03, 100, 'habla']]), [], 'un eco flojo no le corta');
  assert.deepEqual(oir([[callado, 20, 'habla'], [0.2, 1, 'habla'], [callado, 20, 'habla']]), [], 'un golpe suelto tampoco');
  assert.deepEqual(oir([[0.02, 10, 'habla'], [0.2, 8, 'habla'], [0.1, 5], [callado, 30]]).map(([q]) => q), ['interrumpe', 'fin']);
  // Lo que tarde en hablar él no cuenta para darse por no contestado.
  assert.deepEqual(oir([[callado, 200, 'habla'], [callado, 50], [0.1, 5], [callado, 20]]).map(([q]) => q), ['fin']);
});

test('distingue su propio eco y un «calla»', () => {
  assert.equal(esEco('me gusta mucho el mar', 'A mí me gusta mucho el mar, ¿y a ti?'), true);
  assert.equal(esEco('para, que quiero otra cosa', 'Para eso estoy aquí contigo.'), false);
  assert.equal(esEco('para', 'Para eso estoy.'), false);
  assert.equal(mandaCallar('¡Calla!'), true);
  assert.equal(mandaCallar('espera a la abuela'), false);
});

test('lo que interpreta el modelo se pregunta antes, y acertar o fallar le queda apuntado', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const ENTIENDE = { 'corta un poco el rollo': 'mas_breve', 'menuda contestación más buena': 'premio', 'me duele la cabeza': 'queja' };
  let consultado;
  const pedir = async (url, opciones) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'modelo:prueba' }] });
    const cuerpo = JSON.parse(opciones.body);
    const dicho = cuerpo.messages.at(-1).content;
    if (cuerpo.format?.properties.cambio) {
      consultado = cuerpo.messages;
      const cambio = Object.entries(ENTIENDE).find(([frase]) => dicho.includes(frase))?.[1] ?? 'ninguno';
      return Response.json({ message: { content: JSON.stringify({ cambio }) } });
    }
    const content = JSON.stringify({ texto: 'Vale.', emocion: 'alegre', accion: 'ninguna', rasgo: 'humor', aprendizaje: '' });
    return Response.json({ message: { content } });
  };
  const app = crearApp({ datos, cerebro: crearCerebro({ ollama: crearOllama({ pedir }) }) });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = async (ruta, cuerpo) => (await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();
  const { id } = await enviar('bots', { nombre: 'Pipo' });
  const decir = (texto) => enviar(`bots/${id}/hablar`, { texto });

  let ficha = await decir('corta un poco el rollo');
  assert.equal(ficha.charla.at(-1).texto, '¿Quieres que conteste más corto?');
  assert.ok(!ficha.reglas.some((r) => r.includes('corta')), 'no aplica nada sin permiso');
  ficha = await decir('sí, por favor');
  assert.ok(ficha.reglas.includes('Contesta con una sola frase corta.'));
  assert.deepEqual([ficha.propuesta, ficha.interpretaciones.map((x) => x.ok)], [undefined, [true]]);

  // El premio va a la respuesta de antes, no a la que acaba de dar.
  ficha = await decir('hola');
  const premiada = ficha.charla.at(-1).id;
  ficha = await decir('menuda contestación más buena');
  ficha = await decir('sí');
  assert.equal(ficha.charla.find((m) => m.id === premiada).valorada, 1);

  ficha = await decir('corta un poco el rollo');
  const reglas = [...ficha.reglas];
  ficha = await decir('no');
  assert.deepEqual(ficha.reglas, reglas);
  assert.deepEqual(ficha.interpretaciones.map((x) => x.ok), [true, true, false]);
  // Lo rechazado vuelve como ejemplo de «ninguno».
  await decir('otra cosa');
  const i = consultado.findLastIndex((m) => m.content.includes('corta un poco el rollo'));
  assert.equal(consultado[i + 1].content, '{"cambio":"ninguno"}');

  // Sin hablar de la respuesta no hay queja; y si cambia de tema, la pregunta caduca.
  ficha = await decir('me duele la cabeza');
  assert.equal(ficha.propuesta, undefined);
  await decir('corta un poco el rollo');
  ficha = await decir('cuéntame algo');
  assert.equal(ficha.propuesta, undefined);
  assert.equal(ficha.interpretaciones.length, 3);
});

test('si el modelo solo suelta «...», lo dice con palabras y la voz no falla', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const leido = [];
  const voz = { decir: async (frase) => (leido.push(frase), Buffer.from('audio')) };
  const pedir = async (url, opciones) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'modelo:prueba' }] });
    const content = JSON.stringify({ texto: '...', emocion: 'timido', accion: 'ninguna', rasgo: 'timidez', aprendizaje: '', cambio: 'ninguno' });
    if (!JSON.parse(opciones.body).stream) return Response.json({ message: { content } });
    return new Response(`${JSON.stringify({ message: { content } })}\n`);
  };
  const app = crearApp({ datos, voz, cerebro: crearCerebro({ ollama: crearOllama({ pedir }) }) });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const enviar = (ruta, cuerpo, cabeceras) => fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo) });
  const { id } = await (await enviar('bots', { nombre: 'Pipo' })).json();

  const r = await enviar(`bots/${id}/hablar`, { texto: 'cuenta los cilindros', voz: true }, { accept: 'application/x-ndjson' });
  const partes = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(partes.at(-1).fin.charla.at(-1).texto, 'No sé qué decir.');
  assert.deepEqual(leido, ['No sé qué decir.'], 'a la voz no le llega nada que no suene');
  assert.ok(partes.every((p) => !p.aviso && !p.error));
});

test('un sí o un no sueltos, y la regla con las palabras de la persona', () => {
  assert.deepEqual(['sí', 'Vale, Pipo', 'claro que no', 'no gracias', 'sí pero cuéntame'].map((x) => confirma(x, 'Pipo')), ['si', 'si', null, 'no', null]);
  assert.equal(propuesta({ cambio: 'regla' }, 'No me llames jefe.').ajuste.texto, 'Te pidieron: «No me llames jefe»');
  assert.equal(propuesta({ cambio: 'ninguno' }, 'hola'), null);
  assert.equal(propuesta({ cambio: 'inventado' }, 'hola'), null);
});
