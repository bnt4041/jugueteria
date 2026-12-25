// Dibuja cableado.svg y la tabla de pines del README. Uso: node cableado.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const AQUI = new URL('.', import.meta.url);
const TINTA = '#1f2a37';
const COLORES = {
  BAT: '#dc2626', '5V': '#ea580c', '3V3': '#a16207', GND: '#111827',
  motores: '#92400e', control: '#7c3aed', audio: '#047857', servo: '#c2410c', pantalla: '#1d4ed8', serie: '#be185d', medida: '#475569', distancia: '#0e7490',
};

// Cada caja: posición, ancho, alto y sus pines a izquierda (i) y derecha (d): [nombre, y].
const CAJAS = {
  pilas: { x: 40, y: 70, w: 160, h: 74, titulo: '2 × 18650 en serie', sub: '7,4 V (8,4 cargadas)', d: [['+', 122]], alim: ['GND'] },
  fusible: { x: 250, y: 70, w: 130, h: 74, titulo: 'Fusible 3 A', sub: 'lento', i: [['entra', 122]], d: [['sale', 122]] },
  interruptor: { x: 430, y: 70, w: 130, h: 74, titulo: 'Interruptor', sub: 'KCD11', i: [['entra', 122]], d: [['BAT+', 122]] },
  regulador: { x: 660, y: 70, w: 170, h: 100, titulo: 'Regulador 5 V 3 A', i: [['IN+', 122]], d: [['OUT+', 122], ['5 V', 150]], alim: ['GND'] },
  d1: { x: 920, y: 70, w: 230, h: 58, titulo: 'D1 · diodo 1N5817', i: [['ánodo', 114]], d: [['a 5V del ESP32', 114]] },
  d2: { x: 920, y: 140, w: 230, h: 58, titulo: 'D2 · diodo 1N5817', sub: '', i: [['ánodo', 184]], d: [['a 5V de la XIAO', 184]] },

  motoresI: { x: 40, y: 250, w: 190, h: 76, titulo: '2 motores izquierdos', sub: 'en paralelo', d: [['cable 1', 294], ['cable 2', 314]] },
  motoresD: { x: 40, y: 340, w: 190, h: 76, titulo: '2 motores derechos', sub: 'en paralelo', d: [['cable 1', 384], ['cable 2', 404]] },
  drv: {
    x: 310, y: 250, w: 170, h: 192, titulo: 'DRV8833', sub: 'controlador de motores',
    i: [['OUT1', 294], ['OUT2', 314], ['OUT3', 384], ['OUT4', 404]],
    d: [['IN1', 294], ['IN2', 320], ['IN3', 346], ['IN4', 372], ['EEP', 398]], alim: ['BAT en VCC', 'GND'],
  },
  medidor: { x: 310, y: 450, w: 170, h: 92, titulo: 'Medidor de batería', sub: 'BAT — 100k — ● — 33k — GND', d: [['●', 500]], alim: ['BAT', 'GND'] },
  esp32: {
    x: 580, y: 250, w: 200, h: 298, titulo: 'ESP32-S3-Zero', sub: 'cuerpo',
    i: [['GP4', 294], ['GP5', 320], ['GP6', 346], ['GP7', 372], ['GP13', 398], ['GP1', 500]],
    d: [['GP8', 294], ['GP9', 318], ['GP10', 342], ['GP2', 420], ['GP11 (TX)', 486], ['GP12 (RX)', 510]], alim: ['5V desde D1', 'GND'],
  },
  amp: { x: 920, y: 250, w: 130, h: 126, titulo: 'MAX98357A', sub: 'amplificador', i: [['BCLK', 294], ['LRC', 318], ['DIN', 342]], d: [['+', 306], ['−', 330]], alim: ['5V', 'GND'] },
  altavoz: { x: 1100, y: 280, w: 80, h: 70, titulo: 'Altavoz', i: [['+', 306], ['−', 330]] },
  servoG: { x: 920, y: 394, w: 230, h: 66, titulo: 'Servo de giro', i: [['señal', 420]], alim: ['5V', 'GND'] },

  pantallas: {
    x: 260, y: 640, w: 220, h: 208, titulo: 'Las 2 pantallas', sub: 'GC9A01, los ojos',
    d: [['CS izq.', 690], ['CS der.', 714], ['DC (ambas)', 738], ['RST (ambas)', 762], ['CLK (ambas)', 786], ['DIN (ambas)', 810]], alim: ['3V3 en VCC y BL', 'GND'],
  },
  xiao: {
    x: 580, y: 640, w: 200, h: 208, titulo: 'XIAO ESP32S3 Sense', sub: 'cabeza: cámara y micro',
    i: [['D0', 690], ['D1', 714], ['D3', 738], ['D4', 762], ['D8', 786], ['D10', 810]],
    d: [['D6 (TX)', 690], ['D7 (RX)', 714], ['D2 (SDA)', 738], ['D9 (SCL)', 762], ['D5', 826]], alim: ['5V desde D2', 'GND'],
  },
  tof: { x: 920, y: 680, w: 230, h: 116, titulo: 'VL53L7CX', sub: 'sensor de distancia', i: [['SDA', 738], ['SCL', 762]], alim: ['3V3 en VIN', 'GND'] },
  servoC: { x: 920, y: 806, w: 230, h: 66, titulo: 'Servo de cabeceo', i: [['señal', 826]], alim: ['5V', 'GND'] },
};

// Cables: [caja, pin, caja, pin, tipo, x del tramo vertical si hace falta].
const CABLES = [
  ['pilas', '+', 'fusible', 'entra', 'BAT'], ['fusible', 'sale', 'interruptor', 'entra', 'BAT'], ['interruptor', 'BAT+', 'regulador', 'IN+', 'BAT'],
  ['regulador', 'OUT+', 'd1', 'ánodo', '5V', 880], ['regulador', '5 V', 'd2', 'ánodo', '5V', 860],
  ['motoresI', 'cable 1', 'drv', 'OUT1', 'motores'], ['motoresI', 'cable 2', 'drv', 'OUT2', 'motores'],
  ['motoresD', 'cable 1', 'drv', 'OUT3', 'motores'], ['motoresD', 'cable 2', 'drv', 'OUT4', 'motores'],
  ['drv', 'IN1', 'esp32', 'GP4', 'control'], ['drv', 'IN2', 'esp32', 'GP5', 'control'], ['drv', 'IN3', 'esp32', 'GP6', 'control'],
  ['drv', 'IN4', 'esp32', 'GP7', 'control'], ['drv', 'EEP', 'esp32', 'GP13', 'control'], ['medidor', '●', 'esp32', 'GP1', 'medida'],
  ['esp32', 'GP8', 'amp', 'BCLK', 'audio'], ['esp32', 'GP9', 'amp', 'LRC', 'audio'], ['esp32', 'GP10', 'amp', 'DIN', 'audio'],
  ['amp', '+', 'altavoz', '+', 'audio'], ['amp', '−', 'altavoz', '−', 'audio'], ['esp32', 'GP2', 'servoG', 'señal', 'servo'],
  ['esp32', 'GP11 (TX)', 'xiao', 'D7 (RX)', 'serie', 880], ['esp32', 'GP12 (RX)', 'xiao', 'D6 (TX)', 'serie', 850],
  ['pantallas', 'CS izq.', 'xiao', 'D0', 'pantalla'], ['pantallas', 'CS der.', 'xiao', 'D1', 'pantalla'],
  ['pantallas', 'DC (ambas)', 'xiao', 'D3', 'pantalla'], ['pantallas', 'RST (ambas)', 'xiao', 'D4', 'pantalla'],
  ['pantallas', 'CLK (ambas)', 'xiao', 'D8', 'pantalla'], ['pantallas', 'DIN (ambas)', 'xiao', 'D10', 'pantalla'],
  ['xiao', 'D5', 'servoC', 'señal', 'servo'],
  ['xiao', 'D2 (SDA)', 'tof', 'SDA', 'distancia'], ['xiao', 'D9 (SCL)', 'tof', 'SCL', 'distancia'],
];

const NOTAS = [
  'Todos los GND van unidos entre sí.',
  'Por el cuello solo pasan cuatro cables: 5V, GND y los dos de datos (rosa). El diodo D2 va en la cabeza.',
  'Los servos y el amplificador toman 5V directo del regulador, sin diodo.',
  'Los motores son de 6 V y la batería da hasta 8,4 V: el programa no debe pasar del 70 % de potencia.',
  'Si una rueda gira al revés, cruza sus dos cables.',
  'No pongas tarjeta SD en la XIAO: usa los mismos pines que las pantallas (D8 y D10).',
  'Pon un condensador de 1000 µF (10 V) entre 5V y GND junto a los servos, y uno de 100 nF en cada motor.',
  'El sensor de distancia va a 3V3, no a 5 V: sus datos subirían a 5 V y la XIAO no lo aguanta.',
  'No cargues las celdas dentro del robot.',
];

const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const texto = (x, y, t, { tam = 13, color = TINTA, peso = 400, ancla = 'start' } = {}) =>
  `<text x="${x}" y="${y}" font-size="${tam}" fill="${color}" font-weight="${peso}" text-anchor="${ancla}">${esc(t)}</text>`;

function pin(caja, nombre) {
  const c = CAJAS[caja];
  const izq = c.i?.find(([n]) => n === nombre);
  const der = c.d?.find(([n]) => n === nombre);
  if (!izq && !der) throw new Error(`${caja} no tiene el pin ${nombre}`);
  return izq ? { x: c.x, y: izq[1], lado: 'i' } : { x: c.x + c.w, y: der[1], lado: 'd' };
}

// Un pin, un cable.
const usados = new Set();
for (const [a, pa, b, pb] of CABLES) {
  for (const clave of [`${a}.${pa}`, `${b}.${pb}`]) {
    if (usados.has(clave)) throw new Error(`Pin usado dos veces: ${clave}`);
    usados.add(clave);
  }
}

const cables = CABLES.map(([a, pa, b, pb, tipo, via]) => {
  const p = pin(a, pa);
  const q = pin(b, pb);
  if (p.y !== q.y && via === undefined) throw new Error(`Cable torcido sin recorrido: ${a}.${pa} → ${b}.${pb}`);
  const d = via === undefined ? `M${p.x} ${p.y}H${q.x}` : `M${p.x} ${p.y}H${via}V${q.y}H${q.x}`;
  return `<path d="${d}" fill="none" stroke="${COLORES[tipo]}" stroke-width="2.5"/>`;
});

const cajas = Object.values(CAJAS).map((c) => {
  const partes = [`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="#fffdf9" stroke="${TINTA}" stroke-width="1.5"/>`,
    texto(c.x + c.w / 2, c.y + 19, c.titulo, { tam: 14, peso: 700, ancla: 'middle' })];
  if (c.sub) partes.push(texto(c.x + c.w / 2, c.y + 34, c.sub, { tam: 11, color: '#5f6874', ancla: 'middle' }));
  for (const [lado, x, ancla] of [['i', c.x + 8, 'start'], ['d', c.x + c.w - 8, 'end']]) {
    for (const [nombre, y] of c[lado] ?? []) {
      partes.push(`<circle cx="${lado === 'i' ? c.x : c.x + c.w}" cy="${y}" r="3.5" fill="${TINTA}"/>`, texto(x, y + 4, nombre, { tam: 12, ancla }));
    }
  }
  // Alimentación: etiquetas de color al pie, para no cruzar la página de cables rojos y negros.
  let x = c.x + 8;
  for (const a of c.alim ?? []) {
    const ancho = a.length * 6.6 + 12;
    const color = COLORES[a.split(' ')[0]];
    partes.push(`<rect x="${x}" y="${c.y + c.h - 23}" width="${ancho}" height="17" rx="4" fill="${color}"/>`,
      texto(x + ancho / 2, c.y + c.h - 10.5, a, { tam: 11, color: '#fff', peso: 700, ancla: 'middle' }));
    x += ancho + 5;
  }
  return partes.join('');
});

const leyenda = [['BAT', 'batería'], ['5V', '5 V'], ['3V3', '3,3 V'], ['GND', 'masa'], ['motores', 'motores'], ['control', 'órdenes a motores'],
  ['audio', 'sonido'], ['servo', 'servos'], ['pantalla', 'pantallas'], ['serie', 'datos cuerpo–cabeza'], ['medida', 'medir batería'], ['distancia', 'sensor de distancia']];

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1122" width="1200" height="1122" font-family="system-ui, Segoe UI, sans-serif">
<rect width="1200" height="1122" fill="#f4efe6"/>
${texto(40, 40, 'Cableado de Tester', { tam: 24, peso: 700 })}
${texto(600, 228, 'CUERPO', { tam: 12, color: '#5f6874', peso: 700, ancla: 'middle' })}
<path d="M30 590H1170" stroke="#8a7f6d" stroke-width="1.5" stroke-dasharray="8 6" fill="none"/>
${texto(40, 614, 'CABEZA (por encima del cuello)', { tam: 12, color: '#5f6874', peso: 700 })}
${cables.join('\n')}
${cajas.join('\n')}
${NOTAS.map((n, i) => texto(40, 892 + i * 22, `• ${n}`)).join('\n')}
${leyenda.map(([k, n], i) => `<rect x="${40 + (i % 6) * 190}" y="${1088 + Math.floor(i / 6) * 20}" width="18" height="6" fill="${COLORES[k]}"/>${texto(64 + (i % 6) * 190, 1095 + Math.floor(i / 6) * 20, n, { tam: 11 })}`).join('')}
</svg>
`;
writeFileSync(new URL('cableado.svg', AQUI), svg);

// La misma información, en tabla, dentro del README.
const PLACAS = ['esp32', 'xiao'];
const filas = PLACAS.flatMap((placa) => {
  const c = CAJAS[placa];
  return [...(c.i ?? []), ...(c.d ?? [])].map(([nombre]) => {
    const cable = CABLES.find(([a, pa, b, pb]) => (a === placa && pa === nombre) || (b === placa && pb === nombre));
    const [a, pa, b, pb] = cable;
    const [otra, suyo] = a === placa ? [b, pb] : [a, pa];
    return `| ${c.titulo} | ${nombre} | ${CAJAS[otra].titulo}: ${suyo} |`;
  });
});
const readme = new URL('README.md', AQUI);
const antes = readFileSync(readme, 'utf8').replace(/\r\n/g, '\n');
const marcas = /<!-- pines -->[\s\S]*<!-- \/pines -->/;
if (!marcas.test(antes)) throw new Error('Faltan las marcas <!-- pines --> en el README');
writeFileSync(readme, antes.replace(marcas, ['<!-- pines -->', '| Placa | Pin | Va a |', '|---|---|---|', ...filas, '<!-- /pines -->'].join('\n')));
console.log(`cableado.svg: ${CABLES.length} cables, ${filas.length} pines de placa, ninguno repetido`);
