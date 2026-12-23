import { fileURLToPath } from 'node:url';
import { crearApp } from './app.js';
import { crearAlmacen } from './almacen.js';
import { crearCerebro } from './cerebro/index.js';
import { crearOllama } from './cerebro/ollama.js';

const puerto = Number(process.env.PORT) || 4600;
const datos = process.env.JUGUETERIA_DATOS || fileURLToPath(new URL('../datos', import.meta.url));
const cerebro = crearCerebro({ ollama: crearOllama({ modelo: process.env.JUGUETERIA_MODELO }) });

// Solo 127.0.0.1: la Juguetería no se ve desde la red.
crearApp({ datos, cerebro }).listen(puerto, '127.0.0.1', async () => {
  const { tipo, modelo } = await cerebro.estado();
  console.log(`La Juguetería abierta en http://localhost:${puerto}`);
  console.log(tipo === 'ollama' ? `Cerebro: ${modelo} (Ollama)` : 'Cerebro: básico (sin modelo)');
  // Deja leída la ficha del bot que abrirá la web.
  const almacen = crearAlmacen(datos);
  const [primero] = await almacen.listar();
  if (primero) await cerebro.calentar(await almacen.leer(primero.id));
});
