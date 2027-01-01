// Dibuja el mundo virtual en 3D con WebGL 2, sin librerías. No sabe nada de física:
// recibe el estado del simulador y lo pinta.
import { altura, RAYOS } from './simulador.js';

// --- Matrices 4x4 por columnas ---
const por = (a, b) => { const r = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
const cadena = (...ms) => ms.reduce(por);
const escala = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
const mover = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotar = (eje, a) => { const c = Math.cos(a), s = Math.sin(a), m = escala(1, 1, 1), [i, j] = { x: [1, 2], y: [2, 0], z: [0, 1] }[eje]; m[i * 5] = c; m[j * 5] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s; return m; };
const menos = (a, b) => a.map((x, i) => x - b[i]);
const punto = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unidad = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

/** Ejes de una cámara en `ojo` que mira a `a`, y su matriz de vista. */
function apuntar(ojo, a) {
  const frente = unidad(menos(a, ojo)), derecha = unidad(cruz(frente, [0, 0, 1])), arriba = cruz(derecha, frente);
  const m = new Float32Array([
    derecha[0], arriba[0], -frente[0], 0, derecha[1], arriba[1], -frente[1], 0, derecha[2], arriba[2], -frente[2], 0,
    -punto(derecha, ojo), -punto(arriba, ojo), punto(frente, ojo), 1]);
  return { ojo, frente, derecha, arriba, m };
}

const VS = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 vista, modelo, sol; out vec3 mundo, normal, local; out vec4 enSol;
void main() { local = p; vec4 w = modelo * vec4(p, 1.); mundo = w.xyz; normal = mat3(modelo) * n; enSol = sol * w; gl_Position = vista * w; }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 mundo, normal, local; in vec4 enSol; out vec4 salida;
uniform vec3 color, camara; uniform float alfa; uniform int modo; uniform sampler2D ojo; uniform vec3 disco; uniform sampler2DShadow sombra;
const vec3 L = vec3(-.38, -.5, .78);
float claro(vec3 n) {
  vec3 s = enSol.xyz / enSol.w * .5 + .5; float t = 0.;
  if (s.x < 0. || s.y < 0. || s.x > 1. || s.y > 1.) return 1.;
  for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) t += texture(sombra, vec3(s.xy + vec2(i, j) / 2048., s.z - .0016));
  return t / 9.;
}
void main() {
  if (modo == 2) { salida = vec4(texture(ojo, vec2(.5 + (local.y - disco.x) / disco.z * .5, .5 + (local.z - disco.y) / disco.z * .5)).rgb, 1.); return; }
  if (modo == 3) { salida = vec4(color, alfa); return; }
  vec3 n = normalize(normal), v = normalize(camara - mundo); if (dot(n, v) < 0.) n = -n;
  vec3 l = normalize(L), base = color;
  if (modo == 1) { // suelo: líneas cada medio metro para notar la distancia
    vec2 g = abs(fract(mundo.xy * 2. - .5) - .5) / fwidth(mundo.xy * 2.);
    base *= 1. - .1 * (1. - min(min(g.x, g.y), 1.));
  }
  float luz = max(dot(n, l), 0.) * claro(n), brillo = modo == 0 ? pow(max(dot(n, normalize(l + v)), 0.), 34.) * .14 * luz : 0.;
  salida = vec4(base * (mix(vec3(.4, .38, .4), vec3(.58, .6, .64), .5 + .5 * n.z) + luz * vec3(.5, .47, .42)) + brillo, alfa);
}`;
const FS_SOL = '#version 300 es\nprecision lowp float; void main() {}';

/** Formas básicas, con sus normales: caja y cilindro apoyados en z = 0 y esfera centrada. */
function formas() {
  const caja = { v: [], n: [], t: [] }, bote = { v: [], n: [], t: [] }, bola = { v: [], n: [], t: [] };
  for (const [nx, ny, nz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const a = nx ? [0, 1, 0] : [1, 0, 0], b = nz ? [0, 1, 0] : [0, 0, 1], i = caja.v.length / 3;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      caja.v.push(...[nx, ny, nz].map((x, k) => (x + a[k] * p + b[k] * q) / 2 + (k === 2 ? 0.5 : 0)));
      caja.n.push(nx, ny, nz);
    }
    caja.t.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const c = Math.cos(2 * Math.PI * i / N), s = Math.sin(2 * Math.PI * i / N);
    bote.v.push(c, s, 0, c, s, 1, c, s, 1); bote.n.push(c, s, 0, c, s, 0, 0, 0, 1);
    if (i < N) { const k = i * 3; bote.t.push(k, k + 3, k + 1, k + 1, k + 3, k + 4, k + 2, k + 5, 3 * N + 3); }
  }
  bote.v.push(0, 0, 1); bote.n.push(0, 0, 1);
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 24; j++) {
    const a = Math.PI * i / 16, b = 2 * Math.PI * j / 24, p = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
    bola.v.push(...p); bola.n.push(...p);
    if (i < 16 && j < 24) { const k = i * 25 + j; bola.t.push(k, k + 25, k + 1, k + 1, k + 25, k + 26); }
  }
  return { caja, bote, bola };
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const PLASTICO = { crema: '#f3e6cb', menta: '#7fc8b8', coral: '#f2745f', grafito: '#3b434d' };
const COPIAS = { 1: [[1, 1]], 2: [[1, 1], [-1, -1]], 4: [[1, 1], [1, -1], [-1, 1], [-1, -1]] };
const RUEDA = new Set(['llanta', 'goma', 'tapacubos']);
const GIRO = 0.45; // medio ángulo de visión en vertical

export function crearEscena(lienzo) {
  const gl = lienzo.getContext('webgl2', { antialias: true });
  if (!gl) return null;

  function programa(fs) {
    const p = gl.createProgram();
    for (const [tipo, fuente] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, fuente); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'n');
    gl.linkProgram(p);
    const u = Object.fromEntries(['vista', 'modelo', 'sol', 'color', 'camara', 'alfa', 'modo', 'ojo', 'disco', 'sombra'].map((x) => [x, gl.getUniformLocation(p, x)]));
    return { p, u };
  }
  const normalP = programa(FS), solP = programa(FS_SOL);
  let U = normalP.u;

  function malla(v, n, t, uso = gl.STATIC_DRAW) {
    const vao = gl.createVertexArray(), buffers = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    [v, n].forEach((datos, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(datos), uso);
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[2]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(t), uso);
    gl.bindVertexArray(null);
    return { vao, n: t.length, soltar() { gl.deleteVertexArray(vao); buffers.forEach((b) => gl.deleteBuffer(b)); } };
  }
  const F = Object.fromEntries(Object.entries(formas()).map(([k, m]) => [k, malla(m.v, m.n, m.t)]));

  // Sombras: el mundo visto desde el sol.
  const profundidad = gl.createTexture(), lienzoSol = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, profundidad);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, lienzoSol);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, profundidad, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // --- Robot: las mismas piezas que se imprimen ---
  let cuerpo = null;
  function ponerCuerpo(C) {
    if (!C) return;
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
    const piezas = C.piezas.filter((p) => !p.compra).map((p) => {
      const v = Float32Array.from(new Int16Array(bytes(p.v)), (x) => x / 100), t = new Uint16Array(bytes(p.t)), n = new Float32Array(v.length);
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [...v.subarray(t[i + k] * 3, t[i + k] * 3 + 3)]);
        const x = cruz(menos(b, a), menos(c, a));
        for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) n[t[i + k] * 3 + j] += x[j];
      }
      return { ...malla(v, n, t), nombre: p.nombre, color: rgb(PLASTICO[p.color] ?? p.color), copias: p.n, gira: p.gira, bascula: p.bascula };
    });
    const [oy, oz, ox, or] = C.ojo;
    const discos = [1, -1].map((s) => {
      const v = [ox + 0.3, s * oy, oz], t = [];
      for (let i = 0; i <= 40; i++) v.push(ox + 0.3, s * oy + or * Math.cos(i * Math.PI / 20), oz + or * Math.sin(i * Math.PI / 20));
      for (let i = 1; i <= 40; i++) t.push(0, i, i + 1);
      return { ...malla(v, v.map((_, i) => (i % 3 ? 0 : 1)), t), disco: [s * oy, oz, or] };
    });
    cuerpo = { piezas, discos, cuello: C.cuello, eje: C.eje };
  }

  // Los ojos se pintan en un lienzo y se pegan en las dos pantallas.
  const pantalla = Object.assign(document.createElement('canvas'), { width: 240, height: 240 }), g = pantalla.getContext('2d');
  const textura = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, textura);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  function ponerOjos({ forma, color, emocion }) {
    g.fillStyle = '#f7f3e9'; g.fillRect(0, 0, 240, 240);
    const [ancho, alto] = { ovalados: [52, 74], redondos: [66, 66], cuadrados: [56, 66] }[forma] ?? [52, 74];
    const h = alto * ({ alegre: 0.45, timido: 0.55, triste: 0.5, cansado: 0.18, sorprendido: 1.15 }[emocion] ?? 1);
    g.fillStyle = color; g.beginPath();
    if (forma === 'cuadrados') g.roundRect(120 - ancho, 122 - h, ancho * 2, h * 2, Math.min(22, h));
    else g.ellipse(120, 122, ancho, h, 0, 0, 7);
    g.fill();
    if (h > 45) { g.fillStyle = '#fff'; g.beginPath(); g.arc(138, 122 - h * 0.43, 15, 0, 7); g.arc(104, 122 + h * 0.38, 7, 0, 7); g.fill(); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pantalla);
  }

  // --- Suelo, con sus cuestas ---
  let suelo = null, sueloDe = null;
  function ponerSuelo(m) {
    if (sueloDe === m) return;
    suelo?.soltar(); sueloDe = m;
    const xs = [-m.ancho / 2, ...(m.perfil ?? []).map(([x]) => x), m.ancho / 2], v = [], n = [], t = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const [a, b] = [xs[i], xs[i + 1]], [ha, hb] = [altura(m, a + 1e-6), altura(m, b - 1e-6)], q = unidad([ha - hb, 0, b - a]), k = v.length / 3;
      v.push(a, -m.fondo / 2, ha, b, -m.fondo / 2, hb, b, m.fondo / 2, hb, a, m.fondo / 2, ha);
      n.push(...q, ...q, ...q, ...q); t.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    suelo = malla(v, n, t);
  }

  const poner = (m, modelo, color, alfa = 1) => {
    gl.uniformMatrix4fv(U.modelo, false, modelo);
    if (color) { gl.uniform3fv(U.color, color); gl.uniform1f(U.alfa, alfa); }
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  };
  const cosa = (c, z = 0, alto = c.alto) => {
    const sitio = por(mover(c.x, c.y, z), rotar('z', c.giro ?? 0));
    if (c.tipo === 'bola') poner(F.bola, por(mover(c.x, c.y, c.z), escala(c.r, c.r, c.r)), rgb(c.color));
    else if (c.tipo === 'alfombra') poner(F.bote, por(mover(c.x, c.y, 0), escala(c.r, c.r, 0.003)), rgb(c.color));
    else if (c.tipo === 'bote') poner(F.bote, por(sitio, escala(c.r, c.r, alto)), rgb(c.color));
    else poner(F.caja, por(sitio, escala(c.ancho, c.fondo, alto)), rgb(c.color));
  };

  /** De pie y de cara al robot: piernas, jersey, brazos, cabeza con pelo y ojos. */
  function persona({ x, y, color }, sim) {
    const giro = Math.atan2(sim.y - y, sim.x - x), [c, s] = [Math.cos(giro), Math.sin(giro)];
    // `a`: hacia delante de la persona; `b`: a su izquierda.
    const en = (a, b) => ({ x: x + a * c - b * s, y: y + a * s + b * c });
    for (const b of [0.045, -0.045]) cosa({ tipo: 'caja', ...en(0, b), ancho: 0.075, fondo: 0.065, giro, color: '#3b4a63' }, 0, 0.46);
    cosa({ tipo: 'caja', ...en(0, 0), ancho: 0.11, fondo: 0.19, giro, color }, 0.46, 0.38);
    for (const b of [0.12, -0.12]) cosa({ tipo: 'caja', ...en(0, b), ancho: 0.055, fondo: 0.05, giro, color }, 0.5, 0.33);
    cosa({ tipo: 'bola', ...en(0, 0), z: 0.97, r: 0.125, color: '#eab893' });
    cosa({ tipo: 'bola', ...en(-0.035, 0), z: 1.015, r: 0.125, color: '#5a3b28' });
    for (const b of [0.042, -0.042]) cosa({ tipo: 'bola', ...en(0.117, b), z: 0.975, r: 0.017, color: '#1f2a37' });
  }

  function robot(sim) {
    const lado = -Math.sign(sim.balanceo) * 0.077;
    const base = cadena(mover(sim.x, sim.y, sim.z), rotar('z', sim.rumbo), rotar('y', -sim.cabeceo), rotar('x', sim.ladeo),
      mover(0, lado, 0), rotar('x', sim.balanceo), mover(0, -lado, 0), escala(0.001, 0.001, 0.001));
    // El cuello: primero gira a un lado y sobre eso sube o baja (milímetros y grados).
    const { lado: aLado = 0, alto: arriba = 0 } = sim.cabeza ?? {};
    const cuello = cuerpo?.cuello ?? 8, eje = cuerpo?.eje ?? 87;
    const giro = cadena(mover(cuello, 0, 0), rotar('z', aLado * Math.PI / 180), mover(-cuello, 0, 0));
    const cabeceo = cadena(giro, mover(cuello, 0, eje), rotar('y', -arriba * Math.PI / 180), mover(-cuello, 0, -eje));
    const rueda = (sx, sy) => cadena(mover(50, 0, 37), rotar('y', sx * (sy > 0 ? sim.izq : sim.der)), mover(-50, 0, -37));
    if (!cuerpo) { // sin cuerpo diseñado: una caja con ruedas y cabeza
      poner(F.caja, cadena(base, mover(0, 0, 20), escala(150, 100, 55)), rgb('#f3e6cb'));
      poner(F.caja, cadena(base, cabeceo, mover(8, 0, 87), escala(52, 104, 60)), rgb('#7fc8b8'));
      for (const y of [23, -23]) poner(F.bote, cadena(base, cabeceo, mover(34, y, 120), rotar('y', Math.PI / 2), escala(16, 16, 2)), rgb('#1f2a37'));
      for (const [sx, sy] of COPIAS[4]) poner(F.bote, cadena(base, escala(sx, sy, 1), rueda(sx, sy), mover(50, 51, 37), rotar('x', -Math.PI / 2), escala(37, 37, 26)), rgb('#3b434d'));
      return;
    }
    for (const p of cuerpo.piezas) {
      for (const [sx, sy] of COPIAS[p.copias]) {
        const sitio = por(base, escala(sx, sy, 1));
        poner(p, RUEDA.has(p.nombre) ? por(sitio, rueda(sx, sy)) : p.bascula ? por(sitio, cabeceo) : p.gira ? por(sitio, giro) : sitio, p.color);
      }
    }
    if (U !== normalP.u) return;
    gl.uniform1i(U.modo, 2);
    for (const d of cuerpo.discos) { gl.uniform3fv(U.disco, d.disco); poner(d, por(base, cabeceo)); }
    gl.uniform1i(U.modo, 0);
  }

  const translucido = (fn) => {
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1i(U.modo, 3);
    fn();
    gl.uniform1i(U.modo, 0); gl.depthMask(true); gl.disable(gl.BLEND);
  };
  const plano = (v, t, color, alfa) => { const m = malla(v, v, t, gl.STREAM_DRAW); poner(m, escala(1, 1, 1), color, alfa); m.soltar(); };

  // --- Cámara ---
  const mira = { modo: 'cuarto', giro: -1.33, alto: 0.88, cerca: 1, detras: null };
  function camara(sim, proporcion) {
    const m = sim.mundo;
    if (mira.modo === 'ojos') {
      // Mira hacia donde apunta la cabeza, no el cuerpo.
      const { lado = 0, alto = 0 } = sim.cabeza ?? {};
      const hacia = sim.rumbo + lado * Math.PI / 180, d = [Math.cos(hacia), Math.sin(hacia)], z = sim.z + 0.125;
      const ojo = [sim.x + d[0] * 0.05, sim.y + d[1] * 0.05, z];
      return apuntar(ojo, [sim.x + d[0], sim.y + d[1], z + Math.tan(sim.cabeceo + alto * Math.PI / 180 - 0.125) * 0.95]);
    }
    let giro = mira.giro, alto = mira.alto, centro = [0, 0, 0.05], radio = Math.hypot(m.ancho, m.fondo) / 2;
    if (mira.modo === 'seguir') {
      // La cámara va detrás con calma, para no marear cuando gira.
      mira.detras ??= sim.rumbo;
      mira.detras += Math.atan2(Math.sin(sim.rumbo - mira.detras), Math.cos(sim.rumbo - mira.detras)) * 0.05;
      giro = mira.detras + Math.PI; alto = 0.5; radio = 0.42; centro = [sim.x, sim.y, sim.z + 0.1];
    } else mira.detras = null;
    const lejos = ((radio * (mira.modo === 'cuarto' && proporcion > 1.2 ? 0.86 : 1)) / Math.sin(GIRO) / Math.min(1.25, proporcion)) * mira.cerca;
    const ojo = [centro[0] + lejos * Math.cos(alto) * Math.cos(giro), centro[1] + lejos * Math.cos(alto) * Math.sin(giro), centro[2] + lejos * Math.sin(alto)];
    return apuntar(ojo, centro);
  }

  let ultima = null;
  function dibujar(sim, { mini, ...vista }) {
    if (mini) {
      // Lo que ven sus ojos: se pinta en una esquina del lienzo, se copia, y encima va la vista de siempre.
      const antes = mira.modo;
      mira.modo = 'ojos';
      const tam = pintar(sim, { ...vista, rayos: null, ventana: [mini.width, mini.height] });
      mira.modo = antes;
      if (tam) mini.getContext('2d').drawImage(lienzo, 0, lienzo.height - tam[1], tam[0], tam[1], 0, 0, mini.width, mini.height);
    }
    pintar(sim, vista);
  }

  function pintar(sim, { rayos, rastro, fondo, ventana }) {
    const m = sim.mundo, w = lienzo.clientWidth, h = lienzo.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (lienzo.width !== Math.round(w * dpr) || lienzo.height !== Math.round(h * dpr)) { lienzo.width = Math.round(w * dpr); lienzo.height = Math.round(h * dpr); }
    ponerSuelo(m);
    const radio = Math.hypot(m.ancho, m.fondo) / 2 + 0.2;
    const luz = apuntar([-3.8, -5, 7.8], [0, 0, 0]);
    const sol = por(new Float32Array([1 / radio, 0, 0, 0, 0, 1 / radio, 0, 0, 0, 0, -2 / 10, 0, 0, 0, -20 / 10, 1]), luz.m);
    const [ancho, alto] = ventana ? [Math.min(ventana[0], lienzo.width), Math.min(ventana[1], lienzo.height)] : [lienzo.width, lienzo.height];
    const proporcion = ventana ? ancho / alto : w / h, cam = camara(sim, proporcion), foco = 1 / Math.tan(GIRO), n0 = 0.03, n1 = 30;
    const lente = new Float32Array([foco / proporcion, 0, 0, 0, 0, foco, 0, 0, 0, 0, (n1 + n0) / (n0 - n1), -1, 0, 0, 2 * n1 * n0 / (n0 - n1), 0]);
    ultima = { cam, proporcion, foco };

    // Las paredes que taparían la vista se quedan en un zócalo, y lo que cuelga de ellas no se pinta.
    const tapa = (c) => mira.modo !== 'ojos' && (Math.abs(c.x) > m.ancho / 2 - 0.02 ? cam.ojo[0] * Math.sign(c.x) > m.ancho / 2 - 0.3
      : Math.abs(c.y) > m.fondo / 2 - 0.02 && cam.ojo[1] * Math.sign(c.y) > m.fondo / 2 - 0.3);
    const todo = () => {
      if (U === normalP.u) gl.uniform1i(U.modo, 1);
      poner(suelo, escala(1, 1, 1), rgb('#ead9bd'));
      if (U === normalP.u) gl.uniform1i(U.modo, 0);
      if (U === normalP.u) for (const p of m.paredes) cosa({ ...p, color: '#f1e9dc' }, 0, tapa(p) ? 0.03 : mira.modo === 'ojos' ? 1.2 : m.escenario === 'casa' ? 0.75 : p.alto);
      for (const c of m.cosas) cosa(c, altura(m, c.x));
      for (const a of m.adornos) if (!tapa(a)) cosa(a, a.z);
      for (const p of m.pelotas) cosa({ ...p, tipo: 'bola', z: p.r + altura(m, p.x) });
      for (const p of m.gente ?? []) persona(p, sim);
      if (mira.modo !== 'ojos' || U !== normalP.u) robot(sim);
    };

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(solP.p); U = solP.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, lienzoSol); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.vista, false, sol);
    todo();

    gl.useProgram(normalP.p); U = normalP.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, ancho, alto);
    gl.clearColor(...fondo, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.vista, false, por(lente, cam.m)); gl.uniformMatrix4fv(U.sol, false, sol); gl.uniform3fv(U.camara, cam.ojo);
    gl.uniform1i(U.ojo, 0); gl.uniform1i(U.sombra, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, profundidad);
    todo();

    translucido(() => {
      const meta = m.meta, z = altura(m, meta.x) + 0.006;
      for (const [r, a] of [[meta.radio, 0.35], [meta.radio * 0.55, 0.5]]) poner(F.bote, por(mover(meta.x, meta.y, z), escala(r, r, 0.001)), rgb('#0f9d8a'), a);
      if (rastro.length > 1) {
        const v = [], t = [];
        rastro.forEach(([x, y], i) => {
          const [xa, ya] = rastro[Math.max(0, i - 1)], [xb, yb] = rastro[Math.min(rastro.length - 1, i + 1)], l = Math.hypot(xb - xa, yb - ya) || 1;
          const [a, b] = [-(yb - ya) / l * 0.007, (xb - xa) / l * 0.007], alto = altura(m, x) + 0.005;
          v.push(x + a, y + b, alto, x - a, y - b, alto);
          if (i) t.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
        });
        plano(v, t, rgb('#c2410c'), 0.55);
      }
      if (rayos && mira.modo !== 'ojos') {
        const x = sim.x + Math.cos(sim.rumbo) * 0.06, y = sim.y + Math.sin(sim.rumbo) * 0.06, v = [x, y, sim.z + 0.012], t = [];
        rayos.forEach((d, i) => {
          const px = x + Math.cos(sim.rumbo + RAYOS[i]) * d, py = y + Math.sin(sim.rumbo + RAYOS[i]) * d;
          v.push(px, py, altura(m, px) + 0.012);
          if (i) t.push(0, i, i + 1);
        });
        plano(v, t, rgb('#2f6fd0'), 0.2);
      }
    });
    return [ancho, alto];
  }

  /** Punto del suelo que hay bajo un píxel del lienzo. */
  function senalar(px, py) {
    if (!ultima) return null;
    const { cam, proporcion, foco } = ultima;
    const a = (2 * px / lienzo.clientWidth - 1) * proporcion / foco, b = (1 - 2 * py / lienzo.clientHeight) / foco;
    const d = cam.frente.map((f, i) => f + cam.derecha[i] * a + cam.arriba[i] * b);
    if (d[2] >= -1e-3) return null;
    const t = -cam.ojo[2] / d[2];
    return { x: cam.ojo[0] + d[0] * t, y: cam.ojo[1] + d[1] * t };
  }

  return { dibujar, senalar, ponerCuerpo, ponerOjos, mira };
}
