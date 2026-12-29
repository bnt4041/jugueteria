import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';

const ADMIN = 'jefa@example.com';
const ANA = 'ana@example.com';
const LUIS = 'luis@example.com';

async function abrir(t, opciones) {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro(), ...opciones });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  return async (correo, ruta, cuerpo, method = cuerpo ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${app.address().port}/api/${ruta}`, {
      method,
      headers: { ...(correo && { 'x-forwarded-email': correo }), ...(cuerpo && { 'content-type': 'application/json' }) },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { estado: r.status, v: await r.json() };
  };
}

test('con administrador, cada cual ve solo sus bots y no crea ninguno', async (t) => {
  const pedir = await abrir(t, { admin: 'Jefa@Example.com' });

  assert.equal((await pedir(null, 'bots')).estado, 403);
  assert.equal((await pedir(ANA, 'bots', { nombre: 'Mío' })).estado, 403);
  const uno = (await pedir(ADMIN, 'bots', { nombre: 'Uno', usuarios: 'ANA@example.com' })).v;
  const dos = (await pedir(ADMIN, 'bots', { nombre: 'Dos' })).v;
  assert.deepEqual(uno.usuarios, [ANA]);

  assert.equal((await pedir(ADMIN, 'bots')).v.length, 2);
  assert.deepEqual((await pedir(ANA, 'bots')).v, [{ id: uno.id, nombre: 'Uno' }]);
  assert.deepEqual((await pedir(LUIS, 'bots')).v, []);

  // Usa el suyo, sin ver con quién lo comparte ni poder cambiarlo.
  assert.equal((await pedir(ANA, `bots/${uno.id}`)).v.usuarios, undefined);
  const editado = await pedir(ANA, `bots/${uno.id}`, { nombre: 'Uno bis', usuarios: LUIS }, 'PUT');
  assert.equal(editado.estado, 200);
  assert.equal(editado.v.usuarios, undefined);
  assert.equal((await pedir(ANA, `bots/${uno.id}/hablar`, { texto: 'hola' })).estado, 200);
  assert.deepEqual((await pedir(ADMIN, `bots/${uno.id}`)).v.usuarios, [ANA]);

  // Los ajenos, como si no existieran, se pida lo que se pida.
  for (const [quien, id] of [[ANA, dos.id], [LUIS, uno.id]]) {
    assert.equal((await pedir(quien, `bots/${id}`)).estado, 404);
    assert.equal((await pedir(quien, `bots/${id}`, { nombre: 'x' }, 'PUT')).estado, 404);
    for (const accion of ['hablar', 'callar', 'vistazo', 'olvidar']) {
      assert.equal((await pedir(quien, `bots/${id}/${accion}`, { texto: 'hola' })).estado, 404, accion);
    }
  }

  assert.equal((await pedir(ANA, 'escenarios', {})).estado, 403);
  assert.equal((await pedir(ADMIN, `bots/${dos.id}`, { usuarios: 'no-es-un-correo' }, 'PUT')).estado, 400);

  const estado = (await pedir(ADMIN, 'estado')).v;
  assert.deepEqual(estado.yo, { correo: ADMIN, admin: true });
  assert.deepEqual(estado.registrados.sort(), [ANA, LUIS]);
  assert.equal((await pedir(LUIS, 'estado')).v.registrados, undefined);
});

test('sin administrador no hay usuarios: todo como en el PC', async (t) => {
  const pedir = await abrir(t);
  assert.equal((await pedir(null, 'bots', { nombre: 'Uno' })).estado, 200);
  assert.equal((await pedir(null, 'bots')).v.length, 1);
  assert.equal((await pedir(null, 'estado')).v.yo, undefined);
});

test('con usuarios, la raíz es la portada y la aplicación está en /jugar', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const abiertas = [];
  t.after(async () => {
    for (const app of abiertas) app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const servir = async (admin) => {
    const app = crearApp({ datos, cerebro: crearCerebro(), admin });
    await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
    abiertas.push(app);
    return async (ruta) => {
      const r = await fetch(`http://127.0.0.1:${app.address().port}${ruta}`);
      return { estado: r.status, tipo: r.headers.get('content-type'), texto: await r.text() };
    };
  };
  const web = await servir(ADMIN), pc = await servir();
  const esApp = (r) => r.texto.includes('src="/app.js"');

  const portada = await web('/');
  assert.equal(portada.estado, 200);
  assert.equal(esApp(portada), false);
  assert.equal(esApp(await web('/jugar')), true);
  assert.equal(esApp(await pc('/')), true);

  // Todo lo que pide la portada existe y está en lo que se deja ver sin cuenta.
  const css = (await web('/portada/portada.css')).texto;
  const pedidos = new Set([...`${portada.texto}${css}`.matchAll(/\/portada\/[\w.-]+/g)].map(([x]) => x));
  assert.ok(pedidos.size >= 6);
  for (const ruta of pedidos) {
    assert.match(ruta, /^\/portada\/[a-z]+\.(css|js|svg|woff2|png)$/);
    assert.equal((await web(ruta)).estado, 200, ruta);
  }
  assert.equal((await web('/portada/cartel.woff2')).tipo, 'font/woff2');
  assert.equal((await web('/portada/LICENCIAS.txt')).estado, 404);

  // Las páginas legales están enlazadas desde la portada, se ven sin cuenta y dan el correo de contacto.
  for (const ruta of ['/privacidad', '/cookies']) {
    assert.ok(portada.texto.includes(`href="${ruta}"`), ruta);
    const pagina = await web(ruta);
    assert.equal(pagina.estado, 200, ruta);
    assert.ok(pagina.texto.includes('mailto:hola@pirueta.online'), ruta);
  }
});
