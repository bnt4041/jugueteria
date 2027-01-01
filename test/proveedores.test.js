import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearAjustesIa } from '../server/ajustes-ia.js';
import { crearClaves } from '../server/claves.js';
import { crearCerebro, leerRespuesta } from '../server/cerebro/index.js';
import { crearExterno } from '../server/cerebro/proveedores.js';
import { crearUso } from '../server/uso.js';

const ADMIN = 'jefa@example.com';
const ANA = 'ana@example.com';
const CLAVE = 'sk-de-mentira-1234567890';

const DICHO = JSON.stringify({ texto: 'Hola desde fuera.', emocion: 'alegre', accion: 'ninguna', rasgo: 'humor', aprendizaje: '' });
const sse = (partes) => new Response(partes.map((p) => `data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`).join(''));

/** Un proveedor de mentira: apunta lo que le piden y contesta lo que diga `responde`. */
async function abrir(t, responde) {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const pedidos = [];
  const pedir = async (url, o) => {
    pedidos.push({ url, cabeceras: o.headers, cuerpo: o.body && JSON.parse(o.body) });
    return responde(url, o.body && JSON.parse(o.body), pedidos.length);
  };
  const ajustes = crearAjustesIa(datos);
  const claves = crearClaves(datos);
  const uso = crearUso(datos);
  const cerebro = crearCerebro({ externo: crearExterno({ claves, pedir }), ajustes, uso });
  const app = crearApp({ datos, cerebro, ajustes, claves, uso, admin: ADMIN });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const api = async (correo, ruta, cuerpo, { method = cuerpo ? 'POST' : 'GET', vivo } = {}) => {
    const r = await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, {
      method,
      headers: { 'x-forwarded-email': correo, ...(cuerpo && { 'content-type': 'application/json' }), ...(vivo && { accept: 'application/x-ndjson' }) },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { estado: r.status, v: vivo ? await r.text() : await r.json() };
  };
  const bot = (await api(ADMIN, 'bots', { nombre: 'Uno', usuarios: ANA })).v;
  return { api, datos, pedidos, bot };
}

const ultimo = (bot) => bot.charla.findLast((m) => m.quien === 'bot');

test('la clave se guarda aparte, no vuelve al navegador y solo la toca el administrador', async (t) => {
  const { api, datos } = await abrir(t, () => Response.json({}));
  assert.equal((await api(ANA, 'admin/claves/openai', { clave: CLAVE })).estado, 403);
  assert.equal((await api(ANA, 'admin/uso')).estado, 403);
  const r = await api(ADMIN, 'admin/claves/openai', { clave: CLAVE });
  assert.equal(r.estado, 200);
  assert.equal(r.v.proveedores.find((p) => p.id === 'openai').final, '7890');
  assert.doesNotMatch(JSON.stringify(r.v), /sk-de-mentira/);
  assert.doesNotMatch(JSON.stringify((await api(ADMIN, 'admin/ia')).v), /sk-de-mentira/);
  assert.equal((await stat(join(datos, 'claves.json'))).mode & 0o777, 0o600);
  assert.equal((await api(ADMIN, 'admin/claves/inventado', { clave: CLAVE })).estado, 400);

  // En un servidor propio, al cambiar la dirección no se le manda la clave que era de la otra.
  await api(ADMIN, 'admin/claves/otro', { clave: CLAVE, url: 'http://uno.local/v1' });
  const cambiada = (await api(ADMIN, 'admin/claves/otro', { url: 'http://dos.local/v1' })).v;
  assert.equal(cambiada.proveedores.find((p) => p.id === 'otro').final, null);

  const quitada = (await api(ADMIN, 'admin/claves/openai', { quitar: true })).v;
  assert.equal(quitada.proveedores.find((p) => p.id === 'openai').listo, false);
});

test('Claude contesta, y se cuenta quién ha gastado y cuánto', async (t) => {
  const { api, pedidos, bot, datos } = await abrir(t, () => Response.json({
    model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text: DICHO }], usage: { input_tokens: 1000, output_tokens: 100 },
  }));
  await api(ADMIN, 'admin/claves/anthropic', { clave: CLAVE });
  await api(ADMIN, 'admin/ia', { charla: { proveedor: 'anthropic', modelo: 'claude-opus-5-6' } });
  const r = (await api(ANA, `bots/${bot.id}/hablar`, { texto: 'mi secreto' })).v;
  assert.equal(ultimo(r).texto, 'Hola desde fuera.');
  assert.equal(r.fuera, 'Claude (Anthropic)');

  const { url, cabeceras, cuerpo } = pedidos.at(-1);
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(cabeceras['x-api-key'], CLAVE);
  assert.equal(cuerpo.temperature, undefined);
  assert.equal(cuerpo.output_config.format.schema.additionalProperties, false);
  assert.equal(cuerpo.fallbacks, 'default');
  assert.equal(cuerpo.messages[0].role, 'user');
  assert.match(cuerpo.system, /Te llamas Uno/);

  const uso = (await api(ADMIN, 'admin/uso')).v;
  assert.deepEqual(uso.filas, [{ bot: bot.id, usuario: ANA, proveedor: 'anthropic', modelo: 'claude-opus-5-6', respuestas: 1, llamadas: 1, entrada: 1000, salida: 100, coste: 0.006, sinPrecio: 0 }]);
  assert.doesNotMatch(await readFile(join(datos, 'uso.jsonl'), 'utf8'), /secreto/);
});

test('lo que llega a trozos se va diciendo, y sin precio se cuenta igual', async (t) => {
  const trozos = [DICHO.slice(0, 20), DICHO.slice(20)];
  const { api, bot } = await abrir(t, () => sse([
    ...trozos.map((content) => ({ choices: [{ delta: { content } }] })),
    { choices: [], usage: { prompt_tokens: 500, completion_tokens: 50 } },
    '[DONE]',
  ]));
  await api(ADMIN, 'admin/claves/openai', { clave: CLAVE });
  await api(ADMIN, `admin/quien/${bot.id}`, { proveedor: 'openai', modelo: 'modelo-raro' });
  const vivo = (await api(ADMIN, `bots/${bot.id}/hablar`, { texto: 'hola' }, { vivo: true })).v;
  assert.match(vivo, /Hola desde fuera\./);

  let uso = (await api(ADMIN, 'admin/uso')).v;
  assert.equal(uso.filas[0].sinPrecio, 1);
  await api(ADMIN, 'admin/precio', { clave: 'openai:modelo-raro', entrada: '2', salida: '8' });
  uso = (await api(ADMIN, `admin/uso/${uso.mes}`)).v;
  assert.equal(uso.filas[0].sinPrecio, 0);
  assert.equal(uso.filas[0].coste, 0.0014);
});

test('si el proveedor no admite el formato se repite sin él, y si falla contesta el de casa', async (t) => {
  let roto = false;
  const { api, bot, pedidos } = await abrir(t, (url, cuerpo) => {
    if (roto) return Response.json({ error: { message: 'sin saldo' } }, { status: 402 });
    if (cuerpo.response_format) return Response.json({ error: { message: 'no admito eso' } }, { status: 400 });
    return Response.json({ choices: [{ message: { content: 'Hola a secas.' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.5 } });
  });
  await api(ADMIN, 'admin/claves/openrouter', { clave: CLAVE });
  await api(ADMIN, 'admin/ia', { charla: { proveedor: 'openrouter', modelo: 'a/b' } });
  let r = (await api(ADMIN, `bots/${bot.id}/hablar`, { texto: 'hola' })).v;
  assert.equal(ultimo(r).texto, 'Hola a secas.');
  assert.equal(pedidos.length, 2);
  // Lo que dice el proveedor que cuesta manda sobre la tabla.
  assert.equal((await api(ADMIN, 'admin/uso')).v.filas[0].coste, 0.5);

  roto = true;
  r = (await api(ADMIN, `bots/${bot.id}/hablar`, { texto: 'sigues ahí' })).v;
  assert.match(ultimo(r).aviso, /OpenRouter no ha contestado/);
  assert.equal((await api(ADMIN, 'admin/uso')).v.filas[0].llamadas, 1);
  assert.match((await api(ADMIN, 'admin/probar', { proveedor: 'openrouter', modelo: 'a/b' })).v.error, /sin saldo/);

  // Un robot puede quedarse en casa aunque los demás salgan.
  const antes = pedidos.length;
  await api(ADMIN, `admin/quien/${bot.id}`, { proveedor: 'local' });
  r = (await api(ADMIN, `bots/${bot.id}/hablar`, { texto: 'en casa' })).v;
  assert.equal(pedidos.length, antes);
  assert.equal(r.fuera, undefined);
});

test('el JSON se saca aunque venga envuelto, y si no hay se toma el texto', () => {
  assert.equal(leerRespuesta('```json\n{"texto":"hola"}\n```').texto, 'hola');
  assert.equal(leerRespuesta('Hola sin más.').texto, 'Hola sin más.');
  // Una respuesta cortada se queda en lo que llegó, no en las llaves.
  assert.equal(leerRespuesta('{"texto":"cortad').texto, 'cortad');
});
