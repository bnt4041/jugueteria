// La portada: las planchas se descuadran con el puntero, los robots miran y contestan.
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const calma = $('.calmar');
const enCalma = () => document.body.classList.contains('calma');

// --- El muro -----------------------------------------------------------------

const muro = $('.muro');
const copias = $$('.copia');

function hablar(copia) {
  const frases = copia.dataset.frases.split('|');
  const n = Number(copia.dataset.n ?? 0);
  copia.dataset.n = (n + 1) % frases.length;
  for (const otra of copias) otra.classList.toggle('habla', otra === copia);
  copia.querySelector('.globo').textContent = frases[n];
}
for (const copia of copias) copia.onclick = () => hablar(copia);

// Al abrir, la tinta entra corrida y se cuadra; después saluda Tester.
requestAnimationFrame(() => requestAnimationFrame(() => muro.classList.remove('imprimiendo')));
setTimeout(() => { if (!$('.copia.habla')) hablar($('.tester')); }, quieto.matches ? 0 : 1000);

// --- Los ojos ------------------------------------------------------------------

const mirones = $$('.copia, .prueba, .puerta');
function mirar(x, y) {
  for (const m of mirones) {
    const r = m.querySelector('.robot').getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height * 0.34);
    const lejos = Math.hypot(dx, dy) || 1, tira = Math.min(1, lejos / 160);
    m.style.setProperty('--px', `${(tira * 17 * dx) / lejos}px`);
    m.style.setProperty('--py', `${(tira * 13 * dy) / lejos}px`);
  }
}
addEventListener('pointermove', (e) => {
  if (enCalma()) return;
  mirar(e.clientX, e.clientY);
  if (quieto.matches || e.pointerType === 'touch') return;
  muro.classList.add('moviendo');
  muro.style.setProperty('--dx', `${(e.clientX / innerWidth - 0.5) * 34}px`);
  muro.style.setProperty('--dy', `${(e.clientY / innerHeight - 0.35) * 22}px`);
}, { passive: true });
addEventListener('pointerdown', (e) => { if (!enCalma()) mirar(e.clientX, e.clientY); }, { passive: true });

// --- El cactus ---------------------------------------------------------------------

const baile = $('.bailar');
baile.onclick = () => {
  const si = $('.pista').classList.toggle('baila');
  baile.setAttribute('aria-pressed', String(si));
  baile.firstElementChild.textContent = si ? 'Que pare' : 'Que baile';
};

// --- Modo calma --------------------------------------------------------------------

function calmar(si) {
  document.body.classList.toggle('calma', si);
  calma.setAttribute('aria-pressed', String(si));
  calma.textContent = si ? 'Más color' : 'Modo calma';
  if (!si) return;
  muro.classList.remove('moviendo');
  for (const p of ['--dx', '--dy']) muro.style.removeProperty(p);
  for (const m of mirones) for (const p of ['--px', '--py']) m.style.removeProperty(p);
}
// Si el navegador no deja guardar, vale para esta visita.
try { if (localStorage.getItem('calma') === '1') calmar(true); } catch {}
calma.onclick = () => {
  calmar(!enCalma());
  try { localStorage.setItem('calma', enCalma() ? '1' : '0'); } catch {}
};

// --- La mezcla -------------------------------------------------------------------

const RECETAS = {
  sombra: {
    dicho: 'Hay mucho ruido aquí',
    curiosidad: '¿De dónde viene? Lo buscamos y nos alejamos.',
    timidez: 'A mí tampoco me gusta. ¿Vamos a un sitio tranquilo?',
    humor: 'Bajo mi volumen. El del mundo no encuentro dónde se baja.',
    carino: 'Estoy contigo. Salimos cuando tú digas.',
    nada: 'Ruido alto. Sitio tranquilo: el pasillo.',
  },
  animo: {
    dicho: 'Hoy he tenido un mal día',
    curiosidad: '¿Qué ha sido lo peor? Empieza por donde quieras.',
    timidez: 'Puedo quedarme aquí callado, si te va mejor.',
    humor: 'Pues que se vaya el día. Nosotros nos quedamos.',
    carino: 'Ven, que me acerco. Y luego se lo contamos a alguien en casa.',
    nada: 'Vaya. Te escucho.',
  },
  estudio: {
    dicho: 'No me salen las fracciones',
    curiosidad: '¿Y si partimos una pizza y miramos qué pasa?',
    timidez: 'Vamos despacio. La primera la hacemos juntos.',
    humor: 'Media pizza más media pizza: una pizza y dos amigos.',
    carino: 'Todavía no te salen. Lo intentamos otra vez, yo no me voy.',
    nada: 'Mira primero el número de abajo.',
  },
  mascota: {
    dicho: '¿Jugamos a la pelota?',
    curiosidad: '¿Una pelota? ¿De qué color? ¿Bota?',
    timidez: 'Vale… pero tú primero. Yo miro desde aquí.',
    humor: 'Aviso: el último robot que me ganó ahora es tostadora.',
    carino: '¡Contigo juego a lo que sea!',
    nada: 'Bueno. Vamos.',
  },
};
const prueba = $('.prueba');
const mandos = $$('[data-rasgo]');
let receta = 'sombra';

function mezclar() {
  const r = Object.fromEntries(mandos.map((m) => [m.dataset.rasgo, Number(m.value)]));
  const c = r.curiosidad / 100, t = r.timidez / 100, h = r.humor / 100, k = r.carino / 100;
  const cara = {
    '--alza': `${c * 24 + h * 6 - t * 6}px`,
    '--parpado': `${Math.max(0, t * 20 + h * 22 - c * 16)}px`,
    '--rubor': Math.max(0, Math.max(t, k) * 2 - 1),
    '--ceja-i': `${h * 18 - t * 20 - k * 5}deg`,
    '--ceja-d': `${t * 20 + k * 5 - h * 20}deg`,
    '--oreja': `${k * 26 + h * 14 - t * 16}deg`,
    '--giro': `${c * 8 - t * 9}deg`,
    '--pupila': 0.9 + k * 0.42 + c * 0.1 - t * 0.16,
  };
  for (const [nombre, valor] of Object.entries(cara)) prueba.style.setProperty(nombre, valor);
  const [rasgo, valor] = Object.entries(r).sort((a, b) => b[1] - a[1])[0];
  const frase = RECETAS[receta][valor < 25 ? 'nada' : rasgo];
  $('#dicho').textContent = `«${RECETAS[receta].dicho}»`;
  if ($('#respuesta').textContent !== frase) $('#respuesta').textContent = frase;
}
for (const m of mandos) m.oninput = mezclar;
for (const b of $$('[data-receta]')) {
  b.onclick = () => {
    receta = b.dataset.receta;
    for (const otro of $$('[data-receta]')) otro.setAttribute('aria-pressed', String(otro === b));
    mezclar();
  };
}
mezclar();
