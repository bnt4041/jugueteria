import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import * as c from '../server/caracter.js';
import { accionesPosibles, percibir, pideMoverse } from '../server/cuerpo.js';
import { crearApp } from '../server/app.js';
import { buscar } from '../server/biblioteca.js';
import { crearInternet, temaBuscado } from '../server/internet.js';
import { crearCerebro, limpiar } from '../server/cerebro/index.js';
import { crearOllama, textoParcial } from '../server/cerebro/ollama.js';
import { porFrases } from '../server/frases.js';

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

test('charlando solo puede moverse si se lo piden', () => {
  assert.equal(pideMoverse('¡Ven aquí!'), true);
  assert.equal(pideMoverse('Me gustan los dinosaurios'), false);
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
    assert.match(enviado.messages[0].content, /Te llamas Pipo/);
    return Response.json({ message: { content: JSON.stringify({ texto: 'Desde el modelo', emocion: 'alegre', accion: 'ninguna', rasgo: 'humor', aprendizaje: '' }) } });
  };
  const cerebro = crearCerebro({ ollama: crearOllama({ pedir }) });
  const contexto = { ficha: c.nuevaFicha({ nombre: 'Pipo' }), entrada: { tipo: 'charla', texto: 'hola' }, acciones: ['ninguna'] };
  assert.equal((await cerebro.responder(contexto)).texto, 'Desde el modelo');
  // Aunque el modelo no lo apunte, «me gusta X» no se pierde.
  const gusto = await cerebro.responder({ ...contexto, entrada: { tipo: 'charla', texto: 'me gustan mucho los dinosaurios' } });
  assert.equal(gusto.aprendizaje, 'A mi persona le gusta: los dinosaurios');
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

test('busca solo el tema, no la frase entera', () => {
  assert.equal(temaBuscado('¿Qué es un volcán?'), 'volcán');
  assert.equal(temaBuscado('busca en internet información sobre los pulpos.'), 'pulpos');
  assert.equal(temaBuscado('me gustan los volcanes'), null);
  assert.equal(temaBuscado('¿quién es mi abuela?'), null);
});

test('la biblioteca encuentra el fragmento que toca', () => {
  const docs = [
    { titulo: 'Volcanes', texto: 'Un volcán expulsa lava y ceniza.' },
    { titulo: 'Mar', texto: 'El pulpo tiene tres corazones.' },
  ];
  assert.equal(buscar(docs, '¿cuántos corazones tiene un pulpo?')[0].titulo, 'Mar');
  assert.deepEqual(buscar(docs, 'hola'), []);
});

test('no lee direcciones de la red local, tampoco tras redirigir', async () => {
  const resolver = async (host) => [{ address: host === 'publica.test' ? '93.184.216.34' : '192.168.1.1' }];
  const pedir = async () => new Response('', { status: 302, headers: { location: 'http://router.test/' } });
  const internet = crearInternet({ pedir, resolver });
  for (const direccion of ['http://127.0.0.1:11434/api/tags', 'http://[::1]/', 'http://router.test/', 'file:///c:/x', 'http://publica.test/']) {
    await assert.rejects(internet.leerPagina(direccion), c.Invalido, direccion);
  }
});

test('de una página web se queda con el texto', async () => {
  const html = '<title>Pulpos &amp; m&aacute;s</title><script>mal()</script><p>Tienen tres corazones.</p>';
  const internet = crearInternet({
    pedir: async () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    resolver: async () => [{ address: '93.184.216.34' }],
  });
  const pagina = await internet.leerPagina('https://publica.test/pulpos');
  assert.equal(pagina.titulo, 'Pulpos & más');
  assert.equal(pagina.texto, 'Tienen tres corazones.');
});

test('API: internet solo si el bot lo tiene, y lo leído espera aprobación; documentos y voz', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const buscados = [];
  const internet = {
    wikipedia: async (tema) => {
      buscados.push(tema);
      return { titulo: 'Pulpo', texto: 'El pulpo tiene tres corazones.', fuente: 'https://es.wikipedia.org/wiki/Pulpo' };
    },
  };
  const voz = { estado: async () => ({ hablar: true, escuchar: true }), decir: async () => Buffer.from('RIFF'), transcribir: async () => 'hola' };
  const app = crearApp({ datos, cerebro: crearCerebro(), internet, voz });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.closeAllConnections();
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  const enviar = async (ruta, cuerpo, method = 'POST') =>
    (await fetch(base + ruta, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

  let ficha = await enviar('/api/bots', { nombre: 'Pipo' });
  const ruta = `/api/bots/${ficha.id}`;
  assert.equal(ficha.cuerpo.internet, false);
  ficha = await enviar(`${ruta}/hablar`, { texto: '¿Qué es un pulpo?' });
  assert.deepEqual(buscados, []);
  assert.match(ficha.charla.at(-1).texto, /No tengo internet/);

  await enviar(ruta, { cuerpo: { internet: true } }, 'PUT');
  ficha = await enviar(`${ruta}/hablar`, { texto: '¿Qué es un pulpo?' });
  assert.deepEqual(buscados, ['pulpo']);
  assert.match(ficha.charla.at(-1).texto, /tres corazones/);
  assert.equal(ficha.documentos.length, 0);
  ficha = await enviar(`${ruta}/pendiente`, { id: ficha.pendientes[0].id, aprobar: true });
  assert.equal(ficha.documentos[0].titulo, 'Wikipedia: Pulpo');

  ficha = await enviar(`${ruta}/documento`, { titulo: 'Casa', texto: 'El gato se llama Bigotes. '.repeat(2000) });
  assert.equal(ficha.documentos.length, 2);
  ficha = await enviar(`${ruta}/hablar`, { texto: '¿Cómo se llama el gato?' });
  assert.deepEqual(ficha.charla.at(-1).fuentes, ['Casa']);
  ficha = await enviar(`${ruta}/borrar-documento`, { id: ficha.documentos[1].id });
  assert.equal(ficha.documentos.length, 1);

  // A trozos: cada frase con su audio, y la ficha al final.
  const vivo = async (cuerpo) => {
    const r = await fetch(`${base}${ruta}/hablar`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify(cuerpo) });
    return { r, lineas: (await r.text()).trim().split('\n').map((l) => JSON.parse(l)) };
  };
  const { r, lineas } = await vivo({ texto: 'hola', voz: true });
  assert.match(r.headers.get('content-type'), /x-ndjson/);
  const frases = lineas.slice(0, -1);
  assert.equal(frases.map((x) => x.frase).join(' '), lineas.at(-1).fin.charla.at(-1).texto);
  assert.ok(frases.every((x) => Buffer.from(x.audio, 'base64').toString() === 'RIFF'));
  assert.ok((await vivo({ texto: 'hola' })).lineas.slice(0, -1).every((x) => !x.audio));
  assert.equal((await vivo({ texto: '  ' })).r.status, 400);
  const oido = await fetch(`${base}/api/oir`, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: 'x' });
  assert.deepEqual(await oido.json(), { texto: 'hola' });
});

test('corta en frases lo que llega a medias y no repite', () => {
  const dichas = [];
  const frases = porFrases((f) => dichas.push(f));
  const json = '{"texto": "¡Hola! Tengo 3.5 años, ¿sabes\\u003f Adiós", "emocion": "alegre"}';
  for (let i = 1; i <= json.length; i++) frases.avanzar(textoParcial(json.slice(0, i)));
  assert.deepEqual(dichas, ['¡Hola!', 'Tengo 3.5 años, ¿sabes?']);
  frases.terminar('¡Hola! Tengo 3.5 años, ¿sabes? Adiós');
  assert.deepEqual(dichas.slice(2), ['Adiós']);
  // Con el texto ya cerrado, la última frase sale sin esperar al resto del JSON.
  const otras = [];
  porFrases((f) => otras.push(f)).avanzar('Sí.', true);
  assert.deepEqual(otras, ['Sí.']);
  // Si el modelo falla a medias, lo del cerebro básico se dice entero.
  frases.terminar('Te escucho.');
  assert.equal(dichas.at(-1), 'Te escucho.');
});

test('lo fijo va delante: lo consultado no cambia lo que el modelo ya había leído', async () => {
  const enviados = [];
  const pedir = async (url, opciones) => {
    enviados.push(JSON.parse(opciones.body).messages);
    return Response.json({ message: { content: JSON.stringify({ texto: 'vale' }) } });
  };
  const ollama = crearOllama({ pedir });
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  const contexto = { ficha, entrada: { tipo: 'charla', texto: 'hola' }, acciones: ['ninguna'] };
  for (let i = 0; i < 20; i++) responderA(ficha, 'mensaje ' + i);
  await ollama.calentar(ficha, 'm');
  await ollama.responder({ ...contexto, consulta: [{ titulo: 'Mar', texto: 'El pulpo.' }] }, 'm');
  const [leido, preguntado] = enviados;
  assert.deepEqual(preguntado.slice(0, -1), leido);
  assert.match(preguntado.at(-1).content, /El pulpo\.[\s\S]*hola$/);
  // La charla no se corre en cada turno: el principio se mantiene.
  responderA(ficha, 'otro');
  await ollama.responder(contexto, 'm');
  assert.deepEqual(enviados.at(-1).slice(0, leido.length), leido);
});

test('el portal enseña el cuerpo diseñado y nada más de su carpeta', async (t) => {
  assert.equal(c.nuevaFicha({ nombre: 'Tester' }).diseno, 'tester');
  assert.equal(c.nuevaFicha({ nombre: 'Tester', diseno: '' }).diseno, '');
  const ficha = c.nuevaFicha({ nombre: 'Pipo' });
  assert.equal(c.editarFicha(ficha, { diseno: '../datos' }).diseno, '');
  assert.equal(c.editarFicha(ficha, { diseno: 'tester' }).diseno, 'tester');

  const app = crearApp({ datos: tmpdir(), cerebro: crearCerebro() });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  const pedir = (ruta) => fetch(`http://127.0.0.1:${app.address().port}${ruta}`);
  for (const archivo of ['visor.html', 'visor.js', 'visor-datos.js', 'cableado.svg', 'stl/chasis.stl']) {
    assert.equal((await pedir(`/cuerpos/tester/${archivo}`)).status, 200, archivo);
  }
  for (const ruta of ['cuerpos/tester/cuerpo.py', 'cuerpos/tester/stl/..%2f..%2fREADME.md', 'cuerpos/tester/stl/no.stl', 'cuerpos/otro/visor.html']) {
    assert.equal((await pedir(`/${ruta}`)).status, 404, ruta);
  }
});

test('solo queda por aprobar lo que ha pasado o lo que le han dicho', async () => {
  const pedir = async (url) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'llama3.2:latest' }] });
    return Response.json({ message: { content: JSON.stringify({ texto: 'Vale', emocion: 'alegre', accion: 'ninguna', rasgo: 'humor', aprendizaje: 'Los sofás son trampolines' }) } });
  };
  const cerebro = crearCerebro({ ollama: crearOllama({ pedir }) });
  const apunta = async (entrada) => (await cerebro.responder({ ficha: c.nuevaFicha({ nombre: 'Pipo' }), entrada, acciones: ['ninguna'] })).aprendizaje;
  const dice = (texto) => apunta({ tipo: 'charla', texto });
  assert.equal(await dice('Hola, ¿cómo vas?'), undefined);
  assert.equal(await dice('¿me gusta el brócoli?'), undefined);
  assert.equal(await dice('no me gusta el brócoli'), 'A mi persona no le gusta: el brócoli');
  assert.equal(await dice('mi perro se llama Toby, ¿y tú?'), 'Me ha dicho: «mi perro se llama Toby»');
  assert.equal(await dice('recuerda que el lunes voy al médico'), 'Me ha dicho: «el lunes voy al médico»');
  assert.equal(await apunta({ tipo: 'suceso', suceso: 'caricia', texto: 'Notas una caricia.' }), 'Sé lo que es cuando le acarician');
});
