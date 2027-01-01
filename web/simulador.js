// Mundo virtual del Aula: física, sentidos y entrenamiento. Sin pantalla ni dependencias,
// así que conduce igual en el navegador, en el hilo que entrena y en las pruebas.
//
// Metros, segundos y radianes; x = delante, y = izquierda. La física es plana, con el
// cabeceo de las rampas y el balanceo de los empujones añadidos: sirve para aprender a
// moverse, no para calcular fuerzas.

/** Medidas del cuerpo de Tester (cuerpos/tester/cuerpo.py). */
export const ROBOT = {
  rueda: 0.037, ejeX: 0.05, via: 0.128, alturaOjos: 0.12,
  velocidad: 0.58, // 150 rpm con ruedas de 74 mm
  acelera: 1.6, // rampa del programa, para no patinar
  derrape: 1.6, // al girar, cuatro ruedas fijas arrastran: gira menos que la cuenta teórica
  vuelcoLado: 57 * Math.PI / 180,
  // Círculos que cubren la planta: dos en el centro y uno por esquina.
  planta: [[0.0175, 0, 0.0775], [-0.0175, 0, 0.0775], [0.065, 0.047, 0.03], [0.065, -0.047, 0.03], [-0.065, 0.047, 0.03], [-0.065, -0.047, 0.03]],
};
const G = 9.81;
const INERCIA = 0.005; // radio de giro al cuadrado
const PASO = 1 / 60;
const PASOS_POR_ORDEN = 3; // decide 20 veces por segundo
export const LIMITE = 30; // segundos que dura un intento

const limitar = (x, a, b) => Math.min(b, Math.max(a, x));
const angulo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Azar repetible: con la misma semilla sale el mismo mundo. */
export function dado(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Escenarios --------------------------------------------------------------

export const ESCENARIOS = {
  casa: { nombre: 'Cuarto', nota: 'Puerta, ventana, base y muebles.' },
  obstaculos: { nombre: 'Obstáculos', nota: 'Cajas y botes que hay que rodear.' },
  eslalon: { nombre: 'Eslalon', nota: 'Conos alternos en un pasillo.' },
  rampa: { nombre: 'Rampa', nota: 'Un listón de 8 mm, una cuesta del 14 % y la bajada.' },
  sorpresa: { nombre: 'Sorpresa', nota: 'Cada vez es distinto.' },
};

const caja = (x, y, ancho, fondo, alto, color, extra) => ({ tipo: 'caja', x, y, ancho, fondo, alto, giro: 0, color, ...extra });
const bote = (x, y, r, alto, color, extra) => ({ tipo: 'bote', x, y, r, alto, color, ...extra });

const PLANOS = {
  casa: () => ({
    ancho: 3.4, fondo: 2.8,
    // `es`: lo que es cada pieza, para que sepa nombrarla. Las que comparten nombre son un solo mueble.
    cosas: [
      caja(-0.55, -1.08, 1.1, 0.42, 0.3, '#7fa8c9', { es: 'sofa' }), caja(-0.55, -1.32, 1.1, 0.1, 0.52, '#6b95b8', { es: 'sofa' }),
      ...[[0.35, 0.3], [0.35, 0.8], [1, 0.3], [1, 0.8]].map(([x, y]) => bote(x, y, 0.03, 0.42, '#a9794f', { es: 'mesa' })),
      bote(1.42, -1.12, 0.13, 0.24, '#c96f4a', { es: 'maceta' }),
      caja(-1.5, 0.95, 0.3, 0.7, 0.62, '#b98d62', { es: 'armario' }),
      caja(0.55, -0.45, 0.16, 0.16, 0.16, '#e2a93b', { giro: 0.5, es: 'cubo' }),
    ],
    adornos: [
      { tipo: 'caja', x: 0.675, y: 0.55, z: 0.42, ancho: 0.8, fondo: 0.66, alto: 0.03, color: '#bd8a5c' },
      { tipo: 'bola', x: 1.42, y: -1.12, z: 0.36, r: 0.17, color: '#5d9a5a' },
      { tipo: 'alfombra', x: -0.35, y: -0.1, r: 0.62, color: '#e6c9b8' },
      { tipo: 'caja', x: -1.55, y: -1.2, z: 0, ancho: 0.24, fondo: 0.3, alto: 0.006, color: '#4f9d8f' },
      { tipo: 'caja', x: 1.695, y: -0.2, z: 0, ancho: 0.02, fondo: 0.7, alto: 0.6, color: '#8a5a3b' },
      { tipo: 'caja', x: 0.1, y: 1.395, z: 0.22, ancho: 0.9, fondo: 0.02, alto: 0.4, color: '#a8d5ea' },
    ],
    pelotas: [{ x: -0.2, y: 0.45, r: 0.06, color: '#d9534a' }],
    inicio: { x: -1.45, y: -0.3, rumbo: 0 },
    sitios: {
      puerta: { nombre: 'Puerta', x: 1.45, y: -0.2 },
      ventana: { nombre: 'Ventana', x: 0.1, y: 1.18 },
      base: { nombre: 'Base', x: -1.5, y: -0.55 },
    },
    meta: 'puerta',
  }),
  obstaculos: () => ({
    ancho: 3, fondo: 3,
    cosas: [
      caja(0.75, 0.35, 0.2, 0.2, 0.24, '#4f9d8f', { giro: 0.3 }), caja(-0.6, -0.75, 0.42, 0.16, 0.18, '#8b7bb8'),
      caja(0.15, -0.7, 0.16, 0.55, 0.2, '#4f9d8f'), bote(-0.75, 0.65, 0.1, 0.28, '#d9704f'),
      bote(1, -0.6, 0.08, 0.22, '#d9704f'), caja(0, 0.45, 0.3, 0.14, 0.2, '#e2a93b', { giro: -0.6 }),
    ],
    inicio: { x: -1.2, y: -1.2, rumbo: 0.8 },
    meta: { x: 1.15, y: 1.15 },
  }),
  eslalon: () => ({
    ancho: 4, fondo: 1.5,
    cosas: [-1.1, -0.55, 0, 0.55, 1.1].map((x, i) => bote(x, i % 2 ? -0.14 : 0.14, 0.06, 0.24, '#e8893a')),
    inicio: { x: -1.75, y: 0, rumbo: 0 },
    meta: { x: 1.7, y: 0 },
  }),
  rampa: () => ({
    ancho: 4.4, fondo: 1.4,
    // Alturas del suelo a lo largo del pasillo.
    perfil: [[-1.4, 0], [-1.39, 0.008], [-1.31, 0.008], [-1.3, 0], [-0.9, 0], [-0.2, 0.1], [0.4, 0.1], [1.1, 0]],
    cosas: [bote(-0.55, 0.38, 0.07, 0.22, '#e8893a'), bote(0.1, -0.1, 0.08, 0.24, '#d9704f'), caja(1.35, 0.3, 0.2, 0.3, 0.2, '#4f9d8f')],
    inicio: { x: -1.95, y: 0, rumbo: 0 },
    meta: { x: 1.9, y: -0.1 },
  }),
  sorpresa: (azar) => {
    const plano = { ancho: 3.2, fondo: 2.8, cosas: [], inicio: { x: -1.35, y: 0, rumbo: 0 }, meta: { x: 1.35, y: 0 } };
    const colores = ['#4f9d8f', '#8b7bb8', '#d9704f', '#e2a93b', '#7fa8c9'];
    const cuantos = 6 + Math.floor(azar() * 4);
    for (let i = 0, probados = 0; i < cuantos && probados < 200; probados++) {
      const x = (azar() - 0.5) * 2.2, y = (azar() - 0.5) * 2.3, color = colores[i % colores.length];
      const cosa = azar() < 0.5
        ? bote(x, y, 0.05 + azar() * 0.09, 0.2 + azar() * 0.12, color)
        : caja(x, y, 0.12 + azar() * 0.3, 0.12 + azar() * 0.2, 0.16 + azar() * 0.14, color, { giro: azar() * 3 });
      const radio = (c) => c.r ?? Math.hypot(c.ancho, c.fondo) / 2;
      // Que quede hueco para pasar entre cada par.
      if (plano.cosas.some((c) => Math.hypot(c.x - x, c.y - y) < radio(c) + radio(cosa) + 0.28)) continue;
      plano.cosas.push(cosa);
      i++;
    }
    return plano;
  },
};

/** Los cuartos importados, tal como llegaron. */
export const IMPORTADOS = new Map();

export function registrarEscenario(id, plano) {
  const { ancho, fondo, cosas, inicio, meta } = plano;
  IMPORTADOS.set(id, plano);
  ESCENARIOS[id] = { nombre: plano.nombre, nota: 'Sacado de un vídeo.' };
  // Una copia cada vez: al entrenar se mueven los muebles.
  PLANOS[id] = () => structuredClone({ ancho, fondo, cosas, inicio, meta });
}

/**
 * Monta un escenario. Con `variar`, cambian la salida, la meta, los muebles y las fuerzas:
 * así no se aprende de memoria un recorrido ni un número exacto del simulador.
 */
export function crearMundo(escenario, semilla = 1, { variar = false } = {}) {
  if (!Object.hasOwn(PLANOS, escenario)) throw new Error('Escenario desconocido.');
  const azar = dado(semilla * 7919 + 13);
  const m = { escenario, azar, adornos: [], pelotas: [], sitios: {}, ruido: 0, brio: 1, agarre: 1, ...PLANOS[escenario](azar) };
  const [mx, my] = [m.ancho / 2, m.fondo / 2];
  if (variar) {
    m.ruido = 0.012;
    m.brio = 0.85 + azar() * 0.3;
    m.agarre = 0.85 + azar() * 0.3;
    if (escenario !== 'casa') for (const c of m.cosas) { c.x += (azar() - 0.5) * 0.12; c.y += (azar() - 0.5) * 0.12; }
  }
  const t = 0.05; // grueso de las paredes
  m.paredes = [
    caja(mx + t / 2, 0, t, m.fondo + 2 * t, 0.28), caja(-mx - t / 2, 0, t, m.fondo + 2 * t, 0.28),
    caja(0, my + t / 2, m.ancho, t, 0.28), caja(0, -my - t / 2, m.ancho, t, 0.28),
  ];
  m.solidos = [...m.paredes, ...m.cosas].map((c) => ({ ...c, cos: Math.cos(c.giro ?? 0), sen: Math.sin(c.giro ?? 0), abarca: c.r ?? Math.hypot(c.ancho, c.fondo) / 2 }));
  m.meta = typeof m.meta === 'string' ? { ...m.sitios[m.meta] } : m.meta;
  if (variar) {
    const libre = (sitio) => {
      for (let i = 0; i < 300; i++) {
        const p = { x: (azar() - 0.5) * (m.ancho - 0.5), y: (azar() - 0.5) * (m.fondo - 0.5) };
        if (hueco(m, p.x, p.y) > sitio) return p;
      }
      return null;
    };
    const pasillo = escenario === 'eslalon' || escenario === 'rampa';
    if (pasillo) {
      m.inicio = { x: m.inicio.x, y: (azar() - 0.5) * 0.5, rumbo: (azar() - 0.5) * 0.8 };
      m.meta = { x: m.meta.x, y: (azar() - 0.5) * 0.6 };
    } else {
      const inicio = libre(0.16) ?? m.inicio;
      let meta = null;
      for (let i = 0; i < 20 && !(meta && Math.hypot(meta.x - inicio.x, meta.y - inicio.y) > 1.2); i++) meta = libre(0.17);
      m.inicio = { ...inicio, rumbo: 0 };
      // Nadie lo deja en el suelo de morros contra un mueble.
      for (let i = 0; i < 20; i++) {
        m.inicio.rumbo = azar() * 2 * Math.PI;
        if (Math.min(...mirar({ mundo: { ...m, ruido: 0 }, ...m.inicio })) > 0.3) break;
      }
      m.meta = meta ?? m.meta;
    }
    for (const p of m.pelotas) Object.assign(p, libre(0.12));
  }
  m.meta.radio = 0.13;
  m.pelotas = m.pelotas.map((p) => ({ ...p, vx: 0, vy: 0 }));
  return m;
}

// --- Personas ----------------------------------------------------------------

/** Estatura de un niño, para que quepa en el cuarto. Lo que estorba de una persona son los pies. */
export const PERSONA = { r: 0.1, alto: 1.15 };
export const MAX_PERSONAS = 4;

/** Las pone en el mundo: se ven y se tropieza con ellas. Sustituye a las que hubiera. */
export function ponerPersonas(mundo, personas) {
  mundo.gente = personas;
  mundo.solidos = mundo.solidos.filter((s) => !s.persona);
  for (const { x, y } of personas) mundo.solidos.push({ tipo: 'bote', x, y, r: PERSONA.r, cos: 1, sen: 0, abarca: PERSONA.r, persona: true });
}

/** ¿Cabe alguien ahí, sin pisar muebles, pelota ni robot? */
export function cabePersona(mundo, { x, y }, robot) {
  return Math.abs(x) < mundo.ancho / 2 && Math.abs(y) < mundo.fondo / 2 && hueco(mundo, x, y) > PERSONA.r + 0.05
    && Math.hypot(x - robot.x, y - robot.y) > 0.4 && mundo.pelotas.every((p) => Math.hypot(x - p.x, y - p.y) > PERSONA.r + p.r + 0.05);
}

/** Un sitio libre para alguien: si puede ser delante del robot, para que le vea llegar. */
export function sitioPersona(mundo, robot, azar = Math.random) {
  for (const lejos of [0.9, 1.2, 0.7]) {
    for (const giro of [0, 0.5, -0.5, 1, -1]) {
      const p = { x: robot.x + Math.cos(robot.rumbo + giro) * lejos, y: robot.y + Math.sin(robot.rumbo + giro) * lejos };
      if (cabePersona(mundo, p, robot)) return p;
    }
  }
  for (let i = 0; i < 300; i++) {
    const p = { x: (azar() - 0.5) * (mundo.ancho - 0.3), y: (azar() - 0.5) * (mundo.fondo - 0.3) };
    if (cabePersona(mundo, p, robot)) return p;
  }
  return null;
}

// --- Geometría ---------------------------------------------------------------

/** Distancia de un punto a un sólido y hacia dónde apartarse de él. */
function separacion(s, x, y) {
  const dx = x - s.x, dy = y - s.y;
  if (s.tipo === 'bote') {
    const l = Math.hypot(dx, dy) || 1e-9;
    return { d: l - s.r, nx: dx / l, ny: dy / l };
  }
  const lx = dx * s.cos + dy * s.sen, ly = dy * s.cos - dx * s.sen;
  const qx = Math.abs(lx) - s.ancho / 2, qy = Math.abs(ly) - s.fondo / 2;
  let nx, ny, d;
  if (qx > 0 && qy > 0) { d = Math.hypot(qx, qy); nx = Math.sign(lx) * qx / d; ny = Math.sign(ly) * qy / d; }
  else if (qx > qy) { d = qx; nx = Math.sign(lx) || 1; ny = 0; }
  else { d = qy; nx = 0; ny = Math.sign(ly) || 1; }
  return { d, nx: nx * s.cos - ny * s.sen, ny: nx * s.sen + ny * s.cos };
}

/** El hueco que hay alrededor de un punto. */
export const hueco = (mundo, x, y) => Math.min(...mundo.solidos.map((s) => separacion(s, x, y).d));

/** A qué distancia corta un rayo a un círculo o a una caja; `max` si no los toca. */
function alcance(s, x, y, dx, dy, max) {
  const px = x - s.x, py = y - s.y;
  if (s.r !== undefined) {
    const b = px * dx + py * dy, c = px * px + py * py - s.r * s.r, q = b * b - c;
    if (q < 0 || (b > 0 && c > 0)) return max;
    return limitar(-b - Math.sqrt(q), 0, max);
  }
  const ox = px * s.cos + py * s.sen, oy = py * s.cos - px * s.sen;
  const vx = dx * s.cos + dy * s.sen, vy = dy * s.cos - dx * s.sen;
  let a = 0, b = max;
  for (const [o, v, mitad] of [[ox, vx, s.ancho / 2], [oy, vy, s.fondo / 2]]) {
    if (Math.abs(v) < 1e-9) { if (Math.abs(o) > mitad) return max; continue; }
    const t1 = (-mitad - o) / v, t2 = (mitad - o) / v;
    a = Math.max(a, Math.min(t1, t2));
    b = Math.min(b, Math.max(t1, t2));
  }
  return a <= b ? a : max;
}

export function altura(mundo, x) {
  const p = mundo.perfil;
  if (!p || x <= p[0][0] || x >= p.at(-1)[0]) return 0;
  const i = p.findIndex(([px]) => px > x);
  const [x0, h0] = p[i - 1], [x1, h1] = p[i];
  return h0 + (h1 - h0) * (x - x0) / (x1 - x0);
}

// --- Robot en el mundo ---------------------------------------------------------

export function crearSim(mundo) {
  return {
    mundo, ...mundo.inicio, v: 0, w: 0, z: 0, cabeceo: 0, ladeo: 0, balanceo: 0, balanceoV: 0,
    izq: 0, der: 0, // ángulo de las ruedas, para dibujarlas
    volcado: false, tocando: false, choques: 0, recorrido: 0, tiempo: 0, holgura: 1,
    recuerda: [0, 0], // lo cerca que estaba lo último visto a cada lado
  };
}

/** Un empujón de lado. `fuerza` 1 es un manotazo: se tambalea; dos seguidos lo pueden tumbar. */
export function empujar(sim, lado, fuerza = 1) {
  sim.balanceoV += lado * 5.5 * fuerza;
  sim.x -= Math.sin(sim.rumbo) * lado * -0.03 * fuerza;
  sim.y += Math.cos(sim.rumbo) * lado * -0.03 * fuerza;
}

function balancear(sim, dt) {
  if (sim.volcado) {
    sim.balanceo += (Math.sign(sim.balanceo) * 1.5 - sim.balanceo) * Math.min(1, dt * 9);
    return;
  }
  if (!sim.balanceo && !sim.balanceoV) return;
  // Bloque que bascula sobre el canto de las ruedas de un lado.
  const antes = Math.sign(sim.balanceo) || Math.sign(sim.balanceoV);
  sim.balanceoV -= antes * 73.6 * Math.sin(ROBOT.vuelcoLado - Math.abs(sim.balanceo)) * dt;
  sim.balanceo += sim.balanceoV * dt;
  if (Math.abs(sim.balanceo) > ROBOT.vuelcoLado) { sim.volcado = true; sim.v = sim.w = 0; }
  else if (Math.sign(sim.balanceo) !== antes) { // las ruedas vuelven al suelo
    sim.balanceoV *= 0.45;
    if (Math.abs(sim.balanceoV) < 0.7) sim.balanceo = sim.balanceoV = 0;
  }
}

/** Avanza la física un paso. `orden`: avance y giro entre -1 y 1. */
export function paso(sim, orden, dt = PASO) {
  const { mundo } = sim, R = ROBOT;
  sim.tiempo += dt;
  balancear(sim, dt);
  rodarPelotas(mundo, dt);
  if (sim.volcado) return;

  const avance = limitar(orden.avance, -1, 1), giro = limitar(orden.giro, -1, 1);
  const izq = limitar(avance - giro * 0.6, -1, 1), der = limitar(avance + giro * 0.6, -1, 1);
  // Cuesta arriba el motor pierde vueltas; cuesta abajo, las gana.
  const tope = R.velocidad * mundo.brio, cuesta = Math.sin(sim.cabeceo) * 0.7;
  const vPide = ((izq + der) / 2) * tope - (avance ? cuesta * tope : 0);
  const wPide = ((der - izq) * tope) / (R.via * R.derrape) * mundo.agarre;
  sim.v += limitar(vPide - sim.v, -R.acelera * dt, R.acelera * dt);
  sim.w += limitar(wPide - sim.w, -14 * dt, 14 * dt);

  const x0 = sim.x, y0 = sim.y;
  const enX = Math.cos(sim.rumbo), enY = Math.sin(sim.rumbo);
  const llano = Math.cos(sim.cabeceo);
  sim.x += enX * sim.v * llano * dt;
  sim.y += enY * sim.v * llano * dt;
  sim.rumbo = angulo(sim.rumbo + sim.w * dt);

  // Choques: se saca al robot del obstáculo, girándolo si le da en una esquina.
  let toca = false;
  sim.holgura = 1;
  const cerca = mundo.solidos.filter((o) => Math.hypot(o.x - sim.x, o.y - sim.y) < o.abarca + 0.33);
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    const c = Math.cos(sim.rumbo), s = Math.sin(sim.rumbo);
    for (const [px, py, r] of R.planta) {
      const rx = px * c - py * s, ry = px * s + py * c;
      for (const solido of cerca) {
        const { d, nx, ny } = separacion(solido, sim.x + rx, sim.y + ry);
        const hueco = d - r;
        if (vuelta === 0 && hueco < sim.holgura) sim.holgura = hueco;
        if (hueco >= 0) continue;
        toca = true;
        const brazo = rx * ny - ry * nx, k = -hueco / (1 + (brazo * brazo) / INERCIA);
        sim.x += nx * k; sim.y += ny * k;
        sim.rumbo += (brazo * k) / INERCIA;
      }
      if (vuelta) continue;
      for (const p of mundo.pelotas) {
        const dx = p.x - sim.x - rx, dy = p.y - sim.y - ry, l = Math.hypot(dx, dy) || 1e-9, mete = r + p.r - l;
        if (mete <= 0) continue;
        p.x += (dx / l) * mete; p.y += (dy / l) * mete;
        const empuje = Math.max(0, (enX * dx + enY * dy) / l * sim.v * 1.35 - (p.vx * dx + p.vy * dy) / l);
        p.vx += (dx / l) * empuje; p.vy += (dy / l) * empuje;
      }
    }
  }
  // Lo que de verdad ha avanzado: contra una pared se queda parado.
  const real = ((sim.x - x0) * enX + (sim.y - y0) * enY) / dt;
  const golpe = Math.abs(sim.v);
  if (toca) {
    if (!sim.tocando && golpe > 0.05) sim.choques++;
    sim.v = Math.sign(sim.v) * Math.min(Math.abs(sim.v), Math.abs(real));
  }
  sim.tocando = toca;
  sim.recorrido += Math.hypot(sim.x - x0, sim.y - y0);
  const vuelta = sim.w * R.via * R.derrape / 2;
  sim.izq += ((sim.v - vuelta) / R.rueda) * dt;
  sim.der += ((sim.v + vuelta) / R.rueda) * dt;

  if (mundo.perfil) apoyar(sim, dt);
}

/** Las cuatro ruedas tocan suelos a distinta altura: de ahí salen el cabeceo y el ladeo. */
function apoyar(sim, dt) {
  const c = Math.cos(sim.rumbo), s = Math.sin(sim.rumbo), lado = ROBOT.via / 2;
  const h = (a, b) => altura(sim.mundo, sim.x + a * ROBOT.ejeX * c - b * lado * s);
  const [di, dd, ti, td] = [h(1, 1), h(1, -1), h(-1, 1), h(-1, -1)];
  const suave = Math.min(1, dt * 25);
  sim.z += ((di + dd + ti + td) / 4 - sim.z) * suave;
  sim.cabeceo += (Math.atan2((di + dd - ti - td) / 2, 2 * ROBOT.ejeX) - sim.cabeceo) * suave;
  sim.ladeo += (Math.atan2((di + ti - dd - td) / 2, 2 * lado) - sim.ladeo) * suave;
}

function rodarPelotas(mundo, dt) {
  for (const p of mundo.pelotas) {
    const v = Math.hypot(p.vx, p.vy);
    if (v < 0.01) { p.vx = p.vy = 0; continue; }
    const frena = Math.max(0, v - 0.25 * dt) / v;
    p.vx *= frena; p.vy *= frena;
    p.x += p.vx * dt; p.y += p.vy * dt;
    for (const s of mundo.solidos) {
      const { d, nx, ny } = separacion(s, p.x, p.y);
      if (d >= p.r) continue;
      p.x += nx * (p.r - d); p.y += ny * (p.r - d);
      const hacia = p.vx * nx + p.vy * ny;
      if (hacia < 0) { p.vx -= 1.6 * hacia * nx; p.vy -= 1.6 * hacia * ny; }
    }
  }
}

// --- Sentidos y decisión -------------------------------------------------------

export const VISTA = 1.5; // metros a los que distingue un obstáculo
const CAMPO = 66 * Math.PI / 180; // lo que abarca la cámara
export const RAYOS = Array.from({ length: 7 }, (_, i) => (i / 6 - 0.5) * CAMPO);
const ENTRADAS = RAYOS.length + 9;
const OCULTAS = 10;
export const PESOS = (ENTRADAS + 1) * OCULTAS + (OCULTAS + 1) * 2;

/** Lo lejos que está lo primero que ve en cada dirección. Sin cámara no ve nada. */
export function mirar(sim, conCamara = true) {
  const x = sim.x + Math.cos(sim.rumbo) * 0.06, y = sim.y + Math.sin(sim.rumbo) * 0.06;
  return RAYOS.map((r) => {
    if (!conCamara) return VISTA;
    const dx = Math.cos(sim.rumbo + r), dy = Math.sin(sim.rumbo + r);
    let d = VISTA;
    for (const s of sim.mundo.solidos) d = alcance(s, x, y, dx, dy, d);
    for (const p of sim.mundo.pelotas) d = alcance(p, x, y, dx, dy, d);
    if (sim.mundo.ruido) d += (sim.mundo.azar() + sim.mundo.azar() - 1) * 2 * sim.mundo.ruido;
    return limitar(d, 0, VISTA);
  });
}

/** El carácter se nota al moverse: la timidez pide más espacio y la curiosidad, ir más deprisa. */
export function estilo(rasgos = {}) {
  return { hueco: 0.05 + 0.13 * (rasgos.timidez ?? 50) / 100, prisa: 0.6 + 0.4 * (rasgos.curiosidad ?? 50) / 100 };
}

/**
 * Decide avance y giro. El instinto va derecho a la meta; lo aprendido (una red pequeña)
 * lo corrige. Sin entrenar los pesos son cero y solo queda el instinto.
 */
export function decidir(sim, pesos, { camara = true, prisa = 1 } = {}, previa = { avance: 0, giro: 0 }) {
  const { meta } = sim.mundo;
  const lejos = Math.hypot(meta.x - sim.x, meta.y - sim.y);
  const rumbo = angulo(Math.atan2(meta.y - sim.y, meta.x - sim.x) - sim.rumbo);
  let avance = Math.max(0, Math.cos(rumbo)) ** 2, giro = limitar(rumbo * 1.2, -1, 1);
  if (pesos) {
    // Cuanto más cerca, más cuenta: entre 10 y 30 cm hay más diferencia que entre 1 m y 1,2.
    const cerca = mirar(sim, camara).map((d) => 1.5 * Math.exp(-d / 0.35));
    // Lo que deja de ver al girar sigue ahí: lo va olvidando en un par de segundos.
    const [a, b] = sim.recuerda;
    sim.recuerda = [Math.max(a * 0.96, cerca[0], cerca[1]), Math.max(b * 0.96, cerca.at(-1), cerca.at(-2))];
    const e = [...cerca, ...sim.recuerda, Math.min(1, lejos / 3), Math.sin(rumbo), Math.cos(rumbo),
      sim.v / ROBOT.velocidad, sim.w / 3, previa.avance, previa.giro];
    let i = 0, sumaA = 0, sumaG = 0;
    const salida = (ENTRADAS + 1) * OCULTAS;
    for (let o = 0; o < OCULTAS; o++) {
      let s = pesos[i++];
      for (let k = 0; k < ENTRADAS; k++) s += pesos[i++] * e[k];
      const h = Math.tanh(s);
      sumaA += h * pesos[salida + o];
      sumaG += h * pesos[salida + OCULTAS + o];
    }
    avance += sumaA + pesos[salida + 2 * OCULTAS];
    giro += sumaG + pesos[salida + 2 * OCULTAS + 1];
  }
  return { avance: limitar(avance, -0.6, 1) * prisa, giro: limitar(giro, -1, 1) };
}

/**
 * Va a por la pelota, esté donde esté. Con `quiere` a 0 se para delante; si no, la empuja
 * hasta darle esos toques. Devuelve la orden y marca `juego.fin` al terminar.
 */
export function aPorLaPelota(sim, juego, pesos, opciones, previa) {
  if (juego.hacia) return llevarPelota(sim, juego, opciones, previa);
  const p = sim.mundo.pelotas[0];
  sim.mundo.meta = { ...sim.mundo.meta, x: p.x, y: p.y };
  const lejos = Math.hypot(p.x - sim.x, p.y - sim.y);
  // De cerca va derecho: lo entrenado le enseñó a esquivar, y la pelota es justo lo que busca.
  const orden = decidir(sim, lejos > 0.5 ? pesos : null, opciones, previa);
  const rapidez = Math.hypot(p.vx, p.vy);
  if (!juego.quiere) {
    orden.avance = Math.min(orden.avance, Math.max(0.2, (lejos - 0.2) * 2.5)); // llega despacio para no golpearla
    juego.fin = lejos < p.r + 0.14;
  } else {
    // Un toque es un empujón nuevo: la pelota coge velocidad y él no se ha separado aún del anterior.
    if (rapidez > (juego.rapidez ?? 0) + 0.1 && lejos < 0.3 && !juego.pegado) { juego.toques++; juego.pegado = true; }
    if (lejos > 0.3) juego.pegado = false;
    juego.fin = juego.toques >= juego.quiere;
  }
  juego.rapidez = rapidez;
  return juego.fin ? orden : sortear(sim, juego, orden, lejos, opciones.camara);
}

/**
 * Lleva la pelota hasta `juego.hacia` empujándola: no tiene brazos. Primero se pone detrás,
 * rodeándola si hace falta, y luego va contra ella. Marca `juego.fin` cuando ha llegado.
 */
function llevarPelota(sim, juego, opciones, previa) {
  const p = sim.mundo.pelotas[0], { hacia } = juego;
  const falta = Math.hypot(hacia.x - p.x, hacia.y - p.y);
  juego.fin = falta < 0.3;
  if (juego.fin) return { avance: 0, giro: 0 };
  const recto = Math.atan2(hacia.y - p.y, hacia.x - p.x);
  const cabe = (x, y) => Math.abs(x) < sim.mundo.ancho / 2 && Math.abs(y) < sim.mundo.fondo / 2 && hueco(sim.mundo, x, y) > 0.1;
  // Pegada a una pared no cabe detrás: entonces empuja de lado hasta despegarla.
  const detras = (desvio) => ({ a: recto + desvio, x: p.x - Math.cos(recto + desvio) * 0.24, y: p.y - Math.sin(recto + desvio) * 0.24 });
  const sitio = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2].map(detras).find((s) => cabe(s.x, s.y)) ?? detras(0);

  const dx = p.x - sim.x, dy = p.y - sim.y, lejos = Math.hypot(dx, dy);
  const alaPelota = Math.atan2(dy, dx), desviado = angulo(alaPelota - sitio.a);
  juego.empuja = lejos < 0.4 && Math.abs(desviado) < (juego.empuja ? 0.8 : 0.35);
  let rumbo, avance, margen;
  if (juego.empuja) {
    // Se abre un poco hacia el lado que endereza el tiro.
    rumbo = alaPelota + limitar(desviado, -0.5, 0.5);
    avance = falta > 0.7 ? 0.55 : 0.35;
    margen = falta;
  } else {
    let { x, y } = sitio;
    // Si está del lado al que tiene que ir, la rodea por un costado para no llevársela al revés.
    const ux = Math.cos(sitio.a), uy = Math.sin(sitio.a);
    if (lejos < 0.5 && -(dx * ux + dy * uy) > -0.1) {
      const lado = ux * -dy - uy * -dx >= 0 ? 1 : -1;
      const costado = (s) => ({ x: p.x - uy * 0.28 * s - ux * 0.12, y: p.y + ux * 0.28 * s - uy * 0.12 });
      ({ x, y } = cabe(costado(lado).x, costado(lado).y) ? costado(lado) : costado(-lado));
    }
    margen = Math.hypot(x - sim.x, y - sim.y);
    rumbo = Math.atan2(y - sim.y, x - sim.x);
    avance = 0.25 + 0.5 * Math.min(1, margen / 0.4);
  }
  const error = angulo(rumbo - sim.rumbo);
  const orden = { avance: Math.abs(error) > 1 ? 0 : avance * Math.cos(error), giro: limitar(error * 1.8, -1, 1) };
  orden.avance = previa.avance + limitar(orden.avance - previa.avance, -0.2, 0.2);
  return sortear(sim, juego, orden, margen, opciones.camara);
}

/**
 * El instinto no esquiva: aparta el morro de lo que tiene más cerca y, si empuja sin avanzar,
 * recula girando hacia donde haya más sitio. La pelota no cuenta como estorbo.
 */
function sortear(sim, estado, orden, lejos, camara) {
  const cosas = mirar({ ...sim, mundo: { ...sim.mundo, pelotas: [] } }, camara);
  const der = Math.min(...cosas.slice(0, 3)), izq = Math.min(...cosas.slice(4));
  const margen = Math.min(0.2, lejos);
  const giro = limitar(orden.giro + 2 * (Math.max(0, margen - der) - Math.max(0, margen - izq)), -1, 1);
  estado.atasco = orden.avance > 0.15 && Math.abs(sim.v) < 0.05 ? (estado.atasco ?? 0) + 1 : 0;
  if (estado.atasco > 10) {
    estado.recula = 16;
    estado.lado = izq > der ? -0.3 : 0.3; // marcha atrás, el morro va hacia el lado contrario del giro
    estado.atasco = 0;
  }
  if (estado.recula > 0) {
    estado.recula--;
    return { avance: -0.5, giro: estado.lado };
  }
  return { avance: orden.avance, giro };
}

/** Va a un sitio enseñado. Si ha entrenado, se fía de lo aprendido. */
export function aPunto(sim, estado, pesos, opciones, previa) {
  const orden = decidir(sim, pesos, opciones, previa);
  if (pesos) return orden;
  const { meta } = sim.mundo;
  return sortear(sim, estado, orden, Math.hypot(meta.x - sim.x, meta.y - sim.y), opciones.camara);
}

export const enMeta = (sim) =>Math.hypot(sim.mundo.meta.x - sim.x, sim.mundo.meta.y - sim.y) < sim.mundo.meta.radio;

/** Un intento completo, tan rápido como se pueda. Devuelve cómo ha ido y su nota. */
export function intentar(mundo, pesos, { hueco: espacio = 0.1, prisa = 1, camara = true } = {}) {
  const sim = crearSim(mundo);
  const lejos = () => Math.hypot(mundo.meta.x - sim.x, mundo.meta.y - sim.y);
  const salida = lejos();
  let orden = { avance: 0, giro: 0 }, apuros = 0, pegado = 0, llego = false;
  while (sim.tiempo < LIMITE && !llego) {
    orden = decidir(sim, pesos, { camara, prisa }, orden);
    for (let i = 0; i < PASOS_POR_ORDEN; i++) paso(sim, orden);
    const dt = PASO * PASOS_POR_ORDEN;
    if (sim.tocando) pegado += dt;
    if (sim.holgura < espacio) apuros += dt * (1 - Math.max(0, sim.holgura) / espacio);
    llego = enMeta(sim);
  }
  const nota = (llego ? 2 : 0) + (1 - lejos() / salida) - (sim.choques ? 0.7 : 0) - 0.4 * Math.min(4, sim.choques) - 0.3 * Math.min(5, pegado)
    - 0.25 * Math.min(8, apuros) - 0.6 * (sim.tiempo / LIMITE);
  return { llego, limpio: llego && sim.choques === 0, choques: sim.choques, segundos: sim.tiempo, nota };
}

/** Porcentaje de intentos en que llega sin chocar, en `cuantos` mundos que no ha visto al entrenar. */
export function examinar(escenario, pesos, opciones, { cuantos = 100, desde = 500_000 } = {}) {
  let limpios = 0, llegadas = 0;
  for (let i = 0; i < cuantos; i++) {
    const r = intentar(crearMundo(escenario, desde + i, { variar: true }), pesos, opciones);
    limpios += r.limpio; llegadas += r.llego;
  }
  return { limpio: Math.round(100 * limpios / cuantos), llega: Math.round(100 * llegadas / cuantos) };
}

// --- Entrenamiento ---------------------------------------------------------------

/**
 * Estrategia evolutiva: prueba variaciones de lo que ya sabe, por parejas opuestas y en los
 * mismos mundos, y se mueve hacia las que sacan mejor nota. Va dando cuenta tras cada ronda; si se le
 * contesta `false`, lo deja ahí. Devuelve lo mejor que ha encontrado, no lo último.
 */
export function* entrenar({ escenario, pesos, rondas = 60, opciones = {}, semilla = 1, parejas = 16, mundos = 5 }) {
  const azar = dado(semilla * 31 + 7);
  const normal = () => Math.sqrt(-2 * Math.log(1 - azar())) * Math.cos(2 * Math.PI * azar());
  const actual = Float64Array.from(pesos ?? { length: PESOS }, (x) => x ?? 0);
  // Con todo a cero la capa oculta no aporta nada y no hay por dónde empezar.
  if (!pesos) for (let i = 0; i < (ENTRADAS + 1) * OCULTAS; i++) actual[i] = normal() * 0.5;
  const m1 = new Float64Array(PESOS), m2 = new Float64Array(PESOS);
  const examen = (p) => examinar(escenario, p, opciones, { cuantos: 50, desde: 900_000 }).limpio;
  let mejor = { pesos: actual.slice(), limpio: examen(actual) }, intentos = 0;
  yield { ronda: 0, limpio: mejor.limpio, mejor: mejor.limpio, intentos, pesos: actual.slice() };

  for (let ronda = 1; ronda <= rondas; ronda++) {
    const paso = 0.15 * (1 - 0.6 * ronda / rondas);
    const pruebas = [];
    const semillas = Array.from({ length: mundos }, () => 1000 + Math.floor(azar() * 400_000));
    for (let p = 0; p < parejas; p++) {
      const ruido = Float64Array.from({ length: PESOS }, normal);
      for (const signo of [1, -1]) {
        const candidato = actual.map((x, i) => x + signo * paso * ruido[i]);
        let nota = 0;
        for (const s of semillas) nota += intentar(crearMundo(escenario, s, { variar: true }), candidato, opciones).nota;
        pruebas.push({ ruido, signo, nota });
        intentos += mundos;
      }
    }
    // Cuenta el puesto, no la nota: así un intento desastroso no lo arrastra todo.
    pruebas.sort((a, b) => a.nota - b.nota);
    const grad = new Float64Array(PESOS);
    pruebas.forEach((p, puesto) => {
      const peso = p.signo * (puesto / (pruebas.length - 1) - 0.5);
      for (let i = 0; i < PESOS; i++) grad[i] += peso * p.ruido[i];
    });
    for (let i = 0; i < PESOS; i++) {
      const g = grad[i] / parejas;
      m1[i] = 0.9 * m1[i] + 0.1 * g;
      m2[i] = 0.99 * m2[i] + 0.01 * g * g;
      actual[i] += 0.08 * (m1[i] / (1 - 0.9 ** ronda)) / (Math.sqrt(m2[i] / (1 - 0.99 ** ronda)) + 1e-8);
    }
    const limpio = examen(actual);
    if (limpio >= mejor.limpio) mejor = { pesos: actual.slice(), limpio };
    if ((yield { ronda, limpio, mejor: mejor.limpio, intentos, pesos: actual.slice() }) === false) break;
  }
  return { pesos: Array.from(mejor.pesos, (x) => Math.round(x * 1e4) / 1e4), intentos };
}
