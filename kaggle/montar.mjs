// Convierte escenario.py (celdas marcadas con «# %%») en el cuaderno que se importa en Kaggle.
import { readFileSync, writeFileSync } from 'node:fs';

const aqui = (archivo) => new URL(archivo, import.meta.url);
const celdas = readFileSync(aqui('escenario.py'), 'utf8').replace(/\r\n/g, '\n').split(/^# %%/m).slice(1).map((trozo) => {
  const [titulo, ...resto] = trozo.split('\n');
  const markdown = titulo.trim() === '[markdown]';
  let lineas = resto.join('\n').trim().split('\n');
  lineas = markdown ? lineas.map((l) => l.replace(/^# ?/, '')) : [`# ${titulo.trim()}`, ...lineas];
  const source = lineas.map((l, i) => (i < lineas.length - 1 ? `${l}\n` : l));
  return markdown
    ? { cell_type: 'markdown', metadata: {}, source }
    : { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source };
});
writeFileSync(aqui('video-a-escenario.ipynb'), `${JSON.stringify({
  cells: celdas,
  metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } },
  nbformat: 4,
  nbformat_minor: 5,
}, null, 1)}\n`);
console.log(`${celdas.length} celdas`);
