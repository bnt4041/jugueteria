const C = window.CUERPO, $ = (s) => document.querySelector(s);
const lienzo = $('canvas'), gl = lienzo.getContext('webgl2', { antialias: true });
const fallo = (t) => { $('#error').textContent = t; $('#error').hidden = false; throw new Error(t); };
if (!C) fallo('Falta visor-datos.js: lo genera cuerpo.py.');
if (!gl) fallo('Este navegador no puede mostrar 3D (WebGL 2).');

// --- Matrices 4x4 por columnas ---
const por = (a, b) => { const r = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
const escala = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
const mover = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotar = (eje, g) => { const a = g * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), m = escala(1, 1, 1), [i, j] = { x: [1, 2], y: [2, 0], z: [0, 1] }[eje]; m[i * 5] = c; m[j * 5] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s; return m; };
const cadena = (...ms) => ms.reduce(por);

// --- Programa ---
const VS = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 vista, modelo; out vec3 mundo, normal, local;
void main() { local = p; vec4 w = modelo * vec4(p, 1.); mundo = w.xyz; normal = mat3(modelo) * n; gl_Position = vista * w; }`;
const FS = `#version 300 es
precision highp float; in vec3 mundo, normal, local; out vec4 salida;
uniform vec3 color, camara; uniform float realce, alfa; uniform int modo; uniform sampler2D ojo; uniform vec4 disco;
void main() {
  if (modo == 1) { float d = length(mundo.xy / vec2(118., 104.)); salida = vec4(.12, .1, .06, .34 * smoothstep(1., .25, d)); return; }
  if (modo == 2) { salida = vec4(texture(ojo, vec2(.5 + (local.y - disco.x) / disco.z * .5, .5 + (local.z - disco.y) / disco.z * .5)).rgb, 1.); return; }
  vec3 n = normalize(normal), v = normalize(camara - mundo); if (dot(n, v) < 0.) n = -n;
  vec3 l = normalize(vec3(.85, .4, .8)); float luz = max(dot(n, l), 0.);
  float cielo = .5 + .5 * n.z, brillo = pow(max(dot(n, normalize(l + v)), 0.), 34.) * .16;
  float relleno = max(dot(n, normalize(vec3(.4, -.9, .2))), 0.) * .16;
  vec3 c = color * (mix(vec3(.36, .33, .33), vec3(.56, .58, .62), cielo) + luz * vec3(.52, .5, .46) + relleno) + brillo;
  salida = vec4(mix(c, vec3(1., .66, .05), realce * .75), alfa);
}`;
const programa = gl.createProgram();
for (const [tipo, fuente] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
  const s = gl.createShader(tipo); gl.shaderSource(s, fuente); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) fallo(gl.getShaderInfoLog(s));
  gl.attachShader(programa, s);
}
gl.linkProgram(programa); gl.useProgram(programa);
const U = Object.fromEntries(['vista', 'modelo', 'color', 'camara', 'realce', 'alfa', 'modo', 'ojo', 'disco'].map((x) => [x, gl.getUniformLocation(programa, x)]));

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
function malla(v, t) {
  const n = new Float32Array(v.length);
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3];
    const u = [0, 1, 2].map((k) => v[b + k] - v[a + k]), w = [0, 1, 2].map((k) => v[c + k] - v[a + k]);
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) n[q + k] += x[k];
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  for (const [nombre, datos] of [['p', v], ['n', n]]) {
    const sitio = gl.getAttribLocation(programa, nombre);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(sitio); gl.vertexAttribPointer(sitio, 3, gl.FLOAT, false, 0, 0);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, t, gl.STATIC_DRAW);
  return { vao, n: t.length };
}
const piezas = C.piezas.map((p) => ({ ...p, ...malla(Float32Array.from(new Int16Array(bytes(p.v)), (x) => x / 100), new Uint16Array(bytes(p.t))) , copias: p.n }));
piezas.forEach((p, i) => { p.indices = new Uint16Array(bytes(C.piezas[i].t)).length; });
const suelo = malla(new Float32Array([-130, -130, 0, 130, -130, 0, 130, 130, 0, -130, 130, 0]), new Uint16Array([0, 1, 2, 0, 2, 3]));
const [OY, OZ, OX, OR] = C.ojo;
const discos = [1, -1].map((s) => {
  const v = [OX, s * OY, OZ], t = [];
  for (let i = 0; i <= 48; i++) v.push(OX, s * OY + OR * Math.cos(i * Math.PI / 24), OZ + OR * Math.sin(i * Math.PI / 24));
  for (let i = 1; i <= 48; i++) t.push(0, i, i + 1);
  return { s, ...malla(new Float32Array(v), new Uint16Array(t)) };
});

// --- Lo que se ve en las pantallas: los ojos de su ficha, que el portal manda aquí ---
let ojos = { forma: 'ovalados', color: '#1f2a37', emocion: 'tranquilo' };
const pantalla = Object.assign(document.createElement('canvas'), { width: 240, height: 240 }), g = pantalla.getContext('2d');
const textura = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, textura);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
function pintarOjo(abierto) {
  g.fillStyle = '#f7f3e9'; g.fillRect(0, 0, 240, 240);
  const [ancho, alto] = { ovalados: [52, 74], redondos: [66, 66], cuadrados: [56, 66] }[ojos.forma] ?? [52, 74];
  const gesto = { alegre: 0.45, timido: 0.55, triste: 0.5, cansado: 0.18, sorprendido: 1.15 }[ojos.emocion] ?? 1;
  const h = Math.max(5, alto * gesto * abierto), y = ojos.emocion === 'timido' ? 150 : 122;
  g.fillStyle = ojos.color; g.beginPath();
  if (ojos.forma === 'cuadrados') g.roundRect(120 - ancho, y - h, ancho * 2, h * 2, Math.min(22, h));
  else g.ellipse(120, y, ancho, h, 0, 0, 7);
  g.fill();
  if (h > 45) { g.fillStyle = '#fff'; g.beginPath(); g.arc(138, y - h * 0.43, 15, 0, 7); g.arc(104, y + h * 0.38, 7, 0, 7); g.fill(); }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pantalla);
}
pintarOjo(1);
addEventListener('message', (e) => {
  if (e.source !== parent || e.origin !== location.origin || !e.data?.ojos) return;
  ojos = e.data.ojos;
  pintarOjo(1); pintar();
});

// --- Estado y mandos ---
const colores = { crema: '#f3e6cb', menta: '#7fc8b8', coral: '#f2745f', grafito: '#3b434d', componente: '#8ea0bd' };
const mira = { giro: 32, alto: 17, cerca: 1 };
let resaltada = null, fijada = null, pendiente = false;
const pintar = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(dibujar); } };
const [AGACHA, LEVANTA, GIRO] = C.limites, TOPE = C.estabilidad['de lado'][0];
Object.assign($('#giro'), { min: -GIRO, max: GIRO, value: 0 });
Object.assign($('#cabeceo'), { min: -AGACHA, max: LEVANTA, value: 0 });
const textos = {
  lejos: (v) => `${v} %`, giro: (v) => `${v}°`, cabeceo: (v) => `${v}°`,
  vuelco: (v) => (v < 1 ? 'en pie' : v < TOPE ? `${v}°, vuelve solo` : `${v}°, vuelca`),
};
for (const id of Object.keys(textos)) {
  const e = $(`#${id}`), poner = () => { e.previousElementSibling.querySelector('output').textContent = textos[id](+e.value); pintar(); };
  e.addEventListener('input', poner); poner();
}
$('#resumen').textContent = `Unos ${C.estabilidad.peso} g montado, por cálculo. De lado aguanta hasta ${TOPE}° sin volcar.`;
for (const nombre of ['crema', 'menta', 'coral', 'grafito']) {
  const l = document.createElement('label'), e = Object.assign(document.createElement('input'), { type: 'color', value: colores[nombre] });
  e.addEventListener('input', () => { colores[nombre] = e.value; pintar(); });
  l.append(e, { crema: 'Cuerpo', menta: 'Cabeza', coral: 'Detalles', grafito: 'Mecánica' }[nombre]); $('#colores').append(l);
}
for (const p of piezas.filter((x) => !x.compra)) {
  const li = document.createElement('li'), a = Object.assign(document.createElement('a'), { href: `stl/${p.nombre}.stl`, textContent: p.nombre.replace('_', ' '), download: '' });
  const s = Object.assign(document.createElement('small'), { textContent: `${p.copias} × ${C.informe[p.nombre].gramos} g ${p.material}` });
  const ver = (v) => () => { resaltada = v; pintar(); };
  li.onpointerenter = a.onfocus = ver(p.nombre); li.onpointerleave = a.onblur = ver(null);
  li.append(a, s); $('#lista').append(li);
}
for (const c of C.componentes) {
  const li = document.createElement('li'), b = Object.assign(document.createElement('button'), { type: 'button' });
  b.setAttribute('aria-pressed', 'false');
  for (const [etiqueta, texto] of [['b', `${c.uds} × ${c.nombre}`], ['small', `${c.para} · ${c.medidas}`], ['small', c.donde]]) {
    b.append(Object.assign(document.createElement(etiqueta), { textContent: texto }));
  }
  const ver = (v) => () => { resaltada = v; pintar(); };
  li.onpointerenter = b.onfocus = ver(c.id); li.onpointerleave = b.onblur = ver(null);
  b.onclick = () => {
    fijada = fijada === c.id ? null : c.id;
    for (const x of document.querySelectorAll('#componentes button')) x.setAttribute('aria-pressed', String(x === b && fijada === c.id));
    pintar();
  };
  li.append(b); $('#componentes').append(li);
}
$('#dentro').onchange = pintar;
const dedos = new Map();
lienzo.addEventListener('pointerdown', (e) => { lienzo.setPointerCapture(e.pointerId); dedos.set(e.pointerId, [e.clientX, e.clientY]); });
for (const t of ['pointerup', 'pointercancel']) lienzo.addEventListener(t, (e) => dedos.delete(e.pointerId));
lienzo.addEventListener('pointermove', (e) => {
  const antes = dedos.get(e.pointerId); if (!antes) return;
  const separa = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const d0 = dedos.size === 2 && separa();
  dedos.set(e.pointerId, [e.clientX, e.clientY]);
  if (d0) mira.cerca = Math.min(2.2, Math.max(0.4, mira.cerca * d0 / separa()));
  else { mira.giro -= (e.clientX - antes[0]) * 0.4; mira.alto = Math.min(88, Math.max(-25, mira.alto + (e.clientY - antes[1]) * 0.3)); }
  pintar();
});
lienzo.addEventListener('wheel', (e) => { e.preventDefault(); mira.cerca = Math.min(2.2, Math.max(0.4, mira.cerca * Math.exp(e.deltaY * 0.001))); pintar(); }, { passive: false });
new ResizeObserver(pintar).observe(lienzo);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', pintar);

const COPIAS = { 1: [[1, 1, 1]], 2: [[1, 1, 1], [-1, -1, 1]], 4: [[1, 1, 1], [1, -1, 1], [-1, 1, 1], [-1, -1, 1]] };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

function translucido(fn) {
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  fn(); gl.depthMask(true); gl.disable(gl.BLEND);
}

function dibujar() {
  pendiente = false;
  const w = lienzo.clientWidth, h = lienzo.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (lienzo.width !== Math.round(w * dpr) || lienzo.height !== Math.round(h * dpr)) { lienzo.width = Math.round(w * dpr); lienzo.height = Math.round(h * dpr); }
  gl.viewport(0, 0, lienzo.width, lienzo.height); gl.clearColor(...getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map((x) => x / 255), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  const f = +$('#lejos').value / 100, inclina = +$('#vuelco').value, proporcion = w / h;
  // Encuadre: abarca el robot montado o todas las piezas separadas.
  const borde = 74.7, t = inclina * Math.PI / 180; // borde: canto de la goma sobre el que se inclina
  const radio = 118 + 125 * f + 14 * Math.sin(t), lejos = radio / Math.sin(0.26) / Math.min(1, proporcion) * mira.cerca, cz = 76 * Math.cos(t) + borde * Math.sin(t) + 88 * f;
  const a = mira.giro * Math.PI / 180, b = mira.alto * Math.PI / 180;
  const camara = [lejos * Math.cos(b) * Math.cos(a), lejos * Math.cos(b) * Math.sin(a), cz + lejos * Math.sin(b)];
  const foco = 1 / Math.tan(0.26), n0 = 20, n1 = 4000;
  const lente = new Float32Array([foco / proporcion, 0, 0, 0, 0, foco, 0, 0, 0, 0, (n1 + n0) / (n0 - n1), -1, 0, 0, 2 * n1 * n0 / (n0 - n1), 0]);
  // La cámara mira a -z: se lleva el mundo (z arriba) a sus ejes.
  const vista = cadena(lente, mover(0, 0, -lejos), rotar('x', mira.alto - 90), rotar('z', -mira.giro - 90), mover(0, 0, -cz));
  gl.uniformMatrix4fv(U.vista, false, vista); gl.uniform3fv(U.camara, camara);

  const cuerpo = cadena(mover(0, 76 * Math.sin(t) - borde * Math.cos(t), 0), rotar('x', inclina), mover(0, borde, 0));
  const base = inclina ? cuerpo : escala(1, 1, 1);
  const giro = cadena(mover(C.cuello, 0, 0), rotar('z', +$('#giro').value), mover(-C.cuello, 0, 0));
  const cabeceo = cadena(giro, mover(C.cuello, 0, C.eje), rotar('y', -$('#cabeceo').value), mover(-C.cuello, 0, -C.eje));
  const poner = (m, modelo, cuantos) => { gl.uniformMatrix4fv(U.modelo, false, modelo); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, cuantos, gl.UNSIGNED_SHORT, 0); };

  gl.uniform1i(U.modo, 0);
  const marcada = resaltada ?? fijada;
  // Por dentro: la carcasa se queda translúcida y se pinta al final.
  const dentro = $('#dentro').checked || C.componentes.some((c) => c.id === marcada);
  const pieza = (p, alfa) => {
    gl.uniform3fv(U.color, rgb(colores[p.color] ?? p.color)); gl.uniform1f(U.realce, p.nombre === marcada ? 1 : 0); gl.uniform1f(U.alfa, alfa);
    const aparte = mover(...p.lejos.map((x) => x * f));
    for (const c of COPIAS[p.copias]) poner(p, cadena(base, escala(...c), p.bascula ? cabeceo : p.gira ? giro : escala(1, 1, 1), aparte), p.indices);
  };
  const carcasa = piezas.filter((p) => !p.compra && dentro && p.nombre !== marcada);
  for (const p of piezas) if (!carcasa.includes(p)) pieza(p, 1);
  gl.uniform1i(U.modo, 2);
  for (const d of discos) { gl.uniform4f(U.disco, d.s * OY, OZ, OR, 0); poner(d, cadena(base, cabeceo, mover(46 * f, 0, 150 * f)), d.n); }
  if (mira.alto > 0) {
    gl.uniform1i(U.modo, 1); translucido(() => poner(suelo, escala(1, 1, 1), 6));
  }
  gl.uniform1i(U.modo, 0);
  translucido(() => { for (const p of carcasa) pieza(p, 0.14); });
}

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const parpadear = () => {
    [0.5, 0.06, 0.5, 1].forEach((x, i) => setTimeout(() => { pintarOjo(x); pintar(); }, i * 55));
    setTimeout(parpadear, 2500 + Math.random() * 3500);
  };
  setTimeout(parpadear, 2000);
}
