import { fileURLToPath } from 'node:url';
import { crearApp } from './app.js';
import { crearAlmacen } from './almacen.js';
import { crearInternet } from './internet.js';
import { crearCerebro } from './cerebro/index.js';
import { crearOllama } from './cerebro/ollama.js';
import { crearAjustesIa } from './ajustes-ia.js';
import { crearClaves } from './claves.js';
import { crearExterno } from './cerebro/proveedores.js';
import { crearUso } from './uso.js';
import { crearVoz } from './voz.js';
import { crearVista } from './vista.js';

// Sin variables, todo en este PC. En Docker (compose.vps.yaml) cada servicio tiene su nombre.
const env = process.env;
const puerto = Number(env.PORT) || 4600;
// Solo 127.0.0.1: la Juguetería no se ve desde la red. Dentro de un contenedor hace falta 0.0.0.0.
const escucha = env.JUGUETERIA_ESCUCHA || '127.0.0.1';
const ollama = env.JUGUETERIA_OLLAMA || undefined;
const datos = process.env.JUGUETERIA_DATOS || fileURLToPath(new URL('../datos', import.meta.url));
// El intérprete es un segundo Ollama (compose.yaml); sin él, el bot solo entiende las frases conocidas.
const interprete = process.env.JUGUETERIA_INTERPRETE || 'http://127.0.0.1:4604';
const ajustes = crearAjustesIa(datos);
const uso = crearUso(datos);
// Lo de este servidor no cuesta dinero, pero también se cuenta.
const alGastar = (gasto) => uso.apuntar({ ...gasto, proveedor: 'local' });
const claves = crearClaves(datos);
const cerebro = crearCerebro({
  ollama: crearOllama({ url: ollama, interprete, modelo: env.JUGUETERIA_MODELO, ajustes: ajustes.actuales, alGastar }),
  externo: crearExterno({ claves }),
  ajustes,
  uso,
});
const voz = crearVoz({ boca: env.JUGUETERIA_BOCA || undefined, oido: env.JUGUETERIA_OIDO || undefined });
const vista = crearVista({ ojo: env.JUGUETERIA_VISTA || undefined, ollama, alGastar });
const internet = crearInternet({ buscador: env.JUGUETERIA_BUSCADOR || 'http://127.0.0.1:4605' });

crearApp({ datos, cerebro, internet, voz, vista, ajustes, claves, uso, dominio: env.JUGUETERIA_DOMINIO, admin: env.JUGUETERIA_ADMIN }).listen(puerto, escucha, async () => {
  const { tipo, modelo } = await cerebro.estado();
  console.log(`La Juguetería abierta en http://localhost:${puerto}`);
  console.log(tipo === 'ollama' ? `Cerebro: ${modelo} (Ollama)` : 'Cerebro: básico (sin modelo)');
  // Deja leída la ficha del bot que abrirá la web.
  const almacen = crearAlmacen(datos);
  const [primero] = await almacen.listar();
  if (!primero) return;
  const ficha = await almacen.leer(primero.id);
  await cerebro.calentar(ficha);
  // La primera vez el intérprete tarda en leer sus ejemplos: que no sea en plena charla.
  await cerebro.interpretar({ dicho: 'hola', vistos: ficha.interpretaciones, espera: 180_000 });
});
