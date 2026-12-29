import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApp } from '../server/app.js';
import { crearCerebro } from '../server/cerebro/index.js';

test('solo atiende a quien llama por localhost o por el dominio configurado', async (t) => {
  const datos = await mkdtemp(join(tmpdir(), 'jugueteria-'));
  const app = crearApp({ datos, cerebro: crearCerebro(), dominio: 'juguetes.ejemplo.com' });
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
  t.after(async () => {
    app.close();
    await rm(datos, { recursive: true, force: true });
  });
  const pedir = (host) => new Promise((ok, mal) => {
    request({ host: '127.0.0.1', port: app.address().port, path: '/', headers: { host } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', mal).end();
  });

  assert.equal(await pedir('localhost:4600'), 200);
  assert.equal(await pedir('juguetes.ejemplo.com'), 200);
  assert.equal(await pedir('otra.web.com'), 403);
  assert.equal(await pedir('juguetes.ejemplo.com.otra.web.com'), 403);
});
