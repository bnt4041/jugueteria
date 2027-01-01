// Los mandos del entorno virtual: conducir, dejarle ir solo, entrenar y ver cómo va.
import { aPorLaPelota, aPunto, cabePersona, crearMundo, crearSim, decidir, empujar, enMeta, ESCENARIOS, estilo, hueco, IMPORTADOS, LIMITE, MAX_PERSONAS, mirar, paso, ponerPersonas, registrarEscenario, sitioPersona, VISTA } from './simulador.js';
import { crearEscena } from './escena.js';

const $ = (s) => document.querySelector(s);
const TECLAS = { ArrowUp: 'avanzar', w: 'avanzar', ArrowDown: 'atras', s: 'atras', ArrowLeft: 'izquierda', a: 'izquierda', ArrowRight: 'derecha', d: 'derecha' };
const SITIO = { ir_puerta: 'puerta', ir_ventana: 'ventana', ir_base: 'base' };
const PELOTA = { ir_pelota: 0, jugar_pelota: 3, traer_pelota: 0 }; // toques que le da
// La cabeza, en grados: [a un lado (+ izquierda), arriba (+) o abajo]. Los topes son los de sus servos.
const MIRADA = { mirar_arriba: [0, 25], mirar_abajo: [0, -20], mirar_izquierda: [70, 0], mirar_derecha: [-70, 0], mirar_frente: [0, 0] };
// Gestos: cuánto dura cada postura (s) y cuáles son.
const GESTOS = {
  asentir: [0.25, [[0, 18], [0, -16], [0, 18], [0, -16], [0, 18], [0, -16]]],
  negar: [0.3, [[35, 0], [-35, 0], [35, 0], [-35, 0], [35, 0], [-35, 0]]],
  mirar_lados: [1.1, [[70, 0], [-70, 0]]],
};
// Cómo lleva la cabeza según se sienta, cuando no está haciendo otra cosa.
const POSTURA = { alegre: [0, 10], curioso: [18, 12], sorprendido: [0, 25], triste: [0, -18], cansado: [0, -20], timido: [-25, -12] };
const SERVO = 140; // grados por segundo
const JERSEY = ['#d9534a', '#4f9d8f', '#8b7bb8', '#e2a93b']; // uno por persona, para distinguirlas
const PASO = 1 / 60;
const numero = (x, d = 0) => x.toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });

export function crearAula({ contar, guardar, ensenarOrden, importar }) {
  const lienzo = $('#v-lienzo'), escena = crearEscena(lienzo);
  let bot = null, visible = false, cuerpoPuesto = null;
  let escenario = 'casa', semilla = 0, sim = null;
  let modo = 'quieto'; // quieto, manual, solo, ensayo (mientras entrena), baile o giro
  let compas = 0, girado = 0, rumboAntes = 0; // por dónde va el baile o la media vuelta
  let orden = { avance: 0, giro: 0 }, pasos = 0, sobra = 0, antes = 0, sucio = true;
  let rastro = [], rayos = null, resultado = null, paseo = 0, gesto = null;
  let mirada = null; // hacia dónde le han pedido mirar, hasta que se hable de otra cosa
  let cabecear = null; // gesto en marcha: { tipo, t }
  let gente = []; // las personas puestas: { nombre, color, x, y }
  let encara = null; // a quién se está girando para mirarle
  let alLlegar = null; // a quién mirar cuando llegue
  let taller = null; // entrenamiento en marcha: { hilo, rondas, va, pesos }
  let propuesta = null; // lo entrenado que espera a que alguien lo apruebe
  let juego = null; // yendo a por la pelota
  let ruta = null; // yendo a un sitio enseñado
  let leccion = null; // la frase que se le está enseñando
  const pulsadas = new Set();

  const opciones = () => ({ ...estilo(bot.rasgos), camara: bot.cuerpo.camara });
  const aprendido = () => bot.movimiento?.[escenario];
  const pesos = () => (modo === 'ensayo' ? taller?.pesos : propuesta?.pesos ?? aprendido()?.pesos) ?? null;

  // --- Mundo ---
  function montar(conservarMeta) {
    const meta = conservarMeta ? sim?.mundo.meta : null;
    // La semilla 0 es el escenario tal como se diseñó; las demás lo cambian de sitio.
    const mundo = crearMundo(escenario, semilla || 1, { variar: semilla > 0 });
    if (meta) mundo.meta = meta;
    sim = crearSim(mundo);
    sim.cabeza = { lado: 0, alto: 0 };
    mirada = null; cabecear = null; encara = null; alLlegar = null;
    colocarGente();
    rastro = []; resultado = null; gesto = null; juego = null; ruta = null; orden = { avance: 0, giro: 0 };
    sucio = true;
  }
  function parar() { dejarPelota(); ruta = null; encara = null; alLlegar = null; modo = 'quieto'; paseo = 0; orden = { avance: 0, giro: 0 }; pulsadas.clear(); }
  // --- Personas ---
  const clave = () => `gente:${bot.id}`;
  function guardarGente() {
    try { localStorage.setItem(clave(), JSON.stringify(gente)); } catch { /* sin almacén: duran hasta recargar */ }
  }
  function leerGente() {
    try {
      const lista = JSON.parse(localStorage.getItem(clave()) ?? '[]');
      return lista.filter((p) => typeof p?.nombre === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, MAX_PERSONAS);
    } catch { return []; }
  }
  /** Cada una en su sitio; si ahí ahora hay un mueble, en otro. */
  function colocarGente() {
    const puestas = [];
    for (const p of gente) {
      ponerPersonas(sim.mundo, puestas);
      const sitio = cabePersona(sim.mundo, p, sim) ? p : sitioPersona(sim.mundo, sim);
      if (sitio) puestas.push({ ...p, x: sitio.x, y: sitio.y });
    }
    ponerPersonas(sim.mundo, puestas);
    sucio = true;
  }
  function pintarGente() {
    $('#v-personas').replaceChildren(...gente.map((p) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: `${p.nombre} ✕`, title: `Quitar a ${p.nombre}` });
      b.style.borderColor = p.color;
      b.onclick = () => { gente = gente.filter((x) => x !== p); parar(); guardarGente(); colocarGente(); pintarGente(); };
      return b;
    }));
    $('#v-persona-mas').disabled = gente.length >= MAX_PERSONAS;
  }
  function anadirPersona(nombre) {
    if (!sim || gente.length >= MAX_PERSONAS) return;
    ponerPersonas(sim.mundo, gente);
    const sitio = sitioPersona(sim.mundo, sim);
    if (!sitio) return;
    const color = JERSEY.find((c) => !gente.some((p) => p.color === c));
    gente = [...gente, { nombre: nombre.trim().slice(0, 24) || `Persona ${gente.length + 1}`, color, ...sitio }];
    guardarGente(); colocarGente(); pintarGente();
  }
  /** Hacia dónde queda un punto, en grados desde donde apunta el cuerpo (+ izquierda). */
  const rumboA = (p) => { const a = Math.atan2(p.y - sim.y, p.x - sim.x) - sim.rumbo; return Math.atan2(Math.sin(a), Math.cos(a)) * 180 / Math.PI; };
  const tope = (x) => Math.max(-70, Math.min(70, x));
  /** La persona que tiene delante y cerca, si la hay. */
  function delante() {
    if (!bot.cuerpo.camara) return null;
    const lejos = (p) => Math.hypot(p.x - sim.x, p.y - sim.y);
    return gente.filter((p) => lejos(p) < 1.6 && Math.abs(rumboA(p)) <= 70).sort((a, b) => lejos(a) - lejos(b))[0] ?? null;
  }
  /** Mirar a alguien: si le queda muy atrás para el cuello, primero gira el cuerpo. */
  function mirarA(p) {
    if (bot.cuerpo.ruedas && !sim.volcado && Math.abs(rumboA(p)) > 60) { encara = p; modo = 'encarar'; compas = 0; }
    else mirada = p;
    sucio = true;
  }

  // Al dejar la pelota, la meta vuelve a ser la de antes.
  function dejarPelota() { if (juego) sim.mundo.meta = juego.meta; juego = null; }

  function irSolo(meta) {
    dejarPelota();
    ruta = null;
    if (!sim || sim.volcado) montar();
    if (meta) sim.mundo.meta = { x: meta.x, y: meta.y, nombre: meta.nombre, radio: sim.mundo.meta.radio };
    else if (enMeta(sim)) montar(true);
    encara = null;
    // Si el destino es junto a alguien, al llegar le mira.
    alLlegar = meta ? gente.find((p) => Math.hypot(p.x - meta.x, p.y - meta.y) < 0.45) ?? null : null;
    Object.assign(sim, { choques: 0, tiempo: 0, recorrido: 0 });
    rastro = []; resultado = null; gesto = null; modo = 'solo'; sucio = true;
    pintar();
  }
  function alAzar() {
    const { ancho, fondo } = sim.mundo;
    for (let i = 0; i < 100; i++) {
      const p = { x: (Math.random() - 0.5) * (ancho - 0.5), y: (Math.random() - 0.5) * (fondo - 0.5) };
      if (hueco(sim.mundo, p.x, p.y) > 0.17 && Math.hypot(p.x - sim.x, p.y - sim.y) > 0.7) return p;
    }
    return sim.mundo.meta;
  }

  // Ocho tiempos de medio segundo: a un lado, al otro, un pasito adelante y otro atrás.
  const BAILE = [[0, 1], [0, -1], [0, -1], [0, 1], [0.35, 0], [-0.35, 0], [0, 1], [0, 1]];
  function moverse(que) {
    parar();
    if (sim.volcado) montar();
    modo = que; compas = 0; girado = 0; rumboAntes = sim.rumbo; resultado = null;
    gesto = 'alegre'; sucio = true;
    ponerOjos(); pintar();
  }
  function finDelMovimiento(g = null) {
    parar(); gesto = g; ponerOjos(); pintar();
  }

  function acabar(llego) {
    if (modo === 'ensayo') { ensayar(); return; }
    if (modo === 'baile' || modo === 'giro') { finDelMovimiento('triste'); return; }
    if (llego && paseo > 1) { paseo--; irSolo(alAzar()); ruta = {}; return; }
    resultado = { escenario, llego, choques: sim.choques, segundos: Math.round(sim.tiempo * 10) / 10, volcado: sim.volcado, solo: modo === 'solo' && !juego && !leccion, juego: juego && { ...juego } };
    gesto = sim.volcado || !llego ? 'triste' : 'alegre';
    const quien = llego ? alLlegar : null;
    parar();
    if (quien) mirarA(quien);
    ponerOjos(); pintar();
  }

  // --- Cabeza ---
  /** Dónde debería tener ahora la cabeza. */
  function postura() {
    if (modo === 'baile') return [compas % 40 < 20 ? 30 : -30, compas % 20 < 10 ? 18 : -10];
    if (modo !== 'quieto') return [0, 0]; // en marcha o girándose mira al frente
    if (cabecear) {
      const [dura, pasos] = GESTOS[cabecear.tipo];
      return pasos[Math.floor(cabecear.t / dura)] ?? [0, 0];
    }
    const ultimo = bot.charla.at(-1), emocion = gesto ?? (ultimo?.quien === 'bot' ? ultimo.emocion : null);
    if (Array.isArray(mirada)) return mirada;
    // A las personas se les mira a la cara, que desde el suelo es todo lo arriba que llega.
    const persona = mirada ?? (['triste', 'cansado', 'timido'].includes(emocion) ? null : delante());
    if (persona) return [Math.round(tope(rumboA(persona))), 25];
    return POSTURA[emocion] ?? [0, 0];
  }
  /** Los servos no saltan: se acercan a su sitio poco a poco. */
  function moverCabeza(dt) {
    if (modo !== 'quieto') { mirada = null; cabecear = null; }
    if (cabecear && (cabecear.t += dt) >= GESTOS[cabecear.tipo][0] * GESTOS[cabecear.tipo][1].length) cabecear = null;
    const [lado, alto] = postura(), paso = SERVO * dt, c = sim.cabeza;
    c.lado += Math.max(-paso, Math.min(paso, lado - c.lado));
    c.alto += Math.max(-paso, Math.min(paso, alto - c.alto));
  }
  const cabezaEnSuSitio = () => {
    const [lado, alto] = postura();
    return !cabecear && sim.cabeza.lado === lado && sim.cabeza.alto === alto;
  };

  // --- Tiempo ---
  function tic(ahora) {
    if (!visible) return;
    requestAnimationFrame(tic);
    sobra = Math.min(0.1, sobra + (ahora - antes) / 1000); antes = ahora;
    const quieto = modo === 'quieto' && !sim.v && !sim.w && !sim.balanceo && !sim.balanceoV && sim.mundo.pelotas.every((p) => !p.vx && !p.vy) && cabezaEnSuSitio();
    if (quieto) sobra = 0;
    for (; sobra >= PASO; sobra -= PASO) {
      if (pasos++ % 3 === 0) mandar();
      const choques = sim.choques;
      paso(sim, orden, PASO);
      moverCabeza(PASO);
      if (sim.choques > choques || Math.abs(sim.balanceo) > 0.08) sobresalto();
      if (pasos % 6 === 0 && !sim.volcado && Math.hypot(sim.x - (rastro.at(-1)?.[0] ?? 9), sim.y - (rastro.at(-1)?.[1] ?? 9)) > 0.03) rastro = [...rastro.slice(-400), [sim.x, sim.y]];
      const rodando = modo === 'solo' || modo === 'ensayo';
      if (modo !== 'quieto' && sim.volcado && Math.abs(sim.balanceo) > 1.45) { acabar(false); break; }
      // Mientras se le enseña, conducirlo a mano no se corta al pisar la meta anterior.
      if (juego ? juego.fin : (rodando || (modo === 'manual' && !leccion)) && enMeta(sim)) { acabar(true); break; }
      if (rodando && sim.tiempo > LIMITE) { acabar(false); break; }
    }
    const girando = escena.mira.modo === 'seguir' && Math.abs(Math.sin(sim.rumbo - (escena.mira.detras ?? 9))) > 0.002;
    if (quieto && !sucio && !girando) return; // parado no gasta
    sucio = false;
    rayos = mirar(sim, bot.cuerpo.camara);
    const fondo = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).slice(0, 3).map((x) => x / 255);
    const verOjos = bot.cuerpo.camara && escena.mira.modo !== 'ojos';
    $('#v-mini').hidden = !verOjos;
    escena.dibujar(sim, { fondo, rastro, rayos: $('#v-rayos').checked && bot.cuerpo.camara ? rayos : null, mini: verOjos ? $('#v-mini canvas') : null });
    datos();
  }

  function mandar() {
    if (modo === 'manual') {
      // Con rampa: un robot no pasa de parado a tope de golpe.
      const quiere = { avance: pulsadas.has('avanzar') - pulsadas.has('atras'), giro: pulsadas.has('izquierda') - pulsadas.has('derecha') };
      for (const k of ['avance', 'giro']) orden[k] += (quiere[k] - orden[k]) * (quiere[k] ? 0.3 : 0.5);
      if (!pulsadas.size && Math.abs(orden.avance) + Math.abs(orden.giro) < 0.02) { orden = { avance: 0, giro: 0 }; modo = 'quieto'; }
    } else if (modo === 'quieto') orden = { avance: 0, giro: 0 };
    else if (modo === 'encarar') {
      const falta = rumboA(encara);
      orden = { avance: 0, giro: Math.max(-1, Math.min(1, falta / 40)) };
      if (Math.abs(falta) < 15 || ++compas > 120) { const quien = encara; parar(); mirarA(quien); if (modo === 'encarar') { parar(); mirada = quien; } }
    } else if (modo === 'baile') {
      const [avance, giro] = BAILE[Math.floor(compas / 10) % BAILE.length];
      orden = { avance, giro };
      if (++compas >= 200) finDelMovimiento(); // diez segundos
    } else if (modo === 'giro') {
      girado += Math.abs(Math.atan2(Math.sin(sim.rumbo - rumboAntes), Math.cos(sim.rumbo - rumboAntes)));
      rumboAntes = sim.rumbo;
      orden = { avance: 0, giro: 1 };
      if (girado >= Math.PI - 0.2 || ++compas > 100) finDelMovimiento();
    }
    else if (juego) orden = aPorLaPelota(sim, juego, pesos(), opciones(), orden);
    else orden = ruta ? aPunto(sim, ruta, pesos(), opciones(), orden) : decidir(sim, pesos(), opciones(), orden);
  }

  let susto = 0;
  function sobresalto() {
    clearTimeout(susto);
    if (gesto !== 'sorprendido') { gesto = 'sorprendido'; ponerOjos(); }
    susto = setTimeout(() => { if (gesto === 'sorprendido') { gesto = null; ponerOjos(); } }, 900);
  }
  function ponerOjos() {
    const ultimo = bot.charla.at(-1);
    escena?.ponerOjos({ ...bot.ojos, emocion: gesto ?? (ultimo?.quien === 'bot' ? ultimo.emocion : 'tranquilo') });
    sucio = true;
  }

  // --- Lo que se lee ---
  function datos() {
    const delante = Math.min(...rayos), grados = (x) => Math.abs(x * 180 / Math.PI);
    const inclina = Math.max(grados(sim.cabeceo), grados(sim.ladeo + sim.balanceo));
    const valores = {
      Velocidad: `${numero(Math.abs(sim.v) * 100)} cm/s`,
      Delante: !bot.cuerpo.camara ? 'sin cámara' : delante >= VISTA ? 'libre' : `${numero(delante * 100)} cm`,
      Inclinación: `${numero(inclina)}°`, Choques: sim.choques, Recorrido: `${numero(sim.recorrido, 1)} m`,
    };
    for (const [k, v] of Object.entries(valores)) {
      let dd = $(`#v-datos [data-k="${k}"]`);
      if (!dd) {
        const caja = document.createElement('div');
        dd = Object.assign(document.createElement('dd')); dd.dataset.k = k;
        caja.append(Object.assign(document.createElement('dt'), { textContent: k }), dd);
        $('#v-datos').append(caja);
      }
      if (dd.textContent !== String(v)) dd.textContent = v;
    }
  }

  const veces = (n) => (n === 1 ? 'un choque' : `${n} choques`);
  function frase(r) {
    if (r.volcado) return `${bot.nombre} ha volcado.`;
    if (r.juego?.hacia) return r.llego ? 'Ha llevado la pelota.' : `${bot.nombre} no ha conseguido llevar la pelota.`;
    if (r.juego?.quiere) return r.juego.toques ? `Ha jugado con la pelota: ${r.juego.toques === 1 ? 'un toque' : `${r.juego.toques} toques`}.` : `${bot.nombre} no ha llegado a tocar la pelota.`;
    if (r.juego) return r.llego ? 'Ha llegado hasta la pelota.' : `${bot.nombre} no ha conseguido llegar a la pelota.`;
    if (!r.llego) return `${bot.nombre} no ha conseguido llegar en ${LIMITE} segundos${r.choques ? ` (${veces(r.choques)})` : ''}.`;
    return `Ha llegado en ${numero(r.segundos, 1)} s ${r.choques ? `con ${veces(r.choques)}` : 'sin chocar'}.`;
  }

  function pintar() {
    if (!bot || !sim) return;
    const ruedas = bot.cuerpo.ruedas, entrenando = Boolean(taller), sabe = propuesta ?? aprendido();
    $('#v-escenario').value = escenario;
    $('#v-escenario').disabled = entrenando || Boolean(propuesta);
    $('#v-cambiar').disabled = entrenando;
    $('#v-importar').disabled = entrenando || Boolean(propuesta);
    for (const b of document.querySelectorAll('#v-mandos button, #v-sitios button')) b.disabled = !ruedas || entrenando;
    $('#v-empujar').disabled = entrenando || sim.volcado;
    $('#v-empezar').disabled = entrenando;
    $('#v-solo').textContent = modo === 'solo' ? 'Parar' : 'Que vaya solo';
    $('#v-empezar').textContent = sim.volcado ? 'Ponerlo de pie' : 'Volver a empezar';
    $('#v-sitios').hidden = escenario !== 'casa';
    $('#v-nota').textContent = !ruedas ? 'Sin ruedas no puede moverse. Pónselas en el Taller.'
      : `${ESCENARIOS[escenario].nota} ${bot.cuerpo.camara ? 'Pulsa en el suelo para mandarlo allí.' : 'Sin cámara va a ciegas.'}`;

    $('#v-leccion').hidden = !leccion;
    if (leccion) {
      for (const o of $('#l-accion').options) o.disabled = escenario !== 'casa' && (Object.hasOwn(SITIO, o.value) || Object.hasOwn(PELOTA, o.value));
      $('#l-texto').textContent = `Enseñándole «${leccion.frase}». Pulsa en el suelo donde debe ir, o condúcelo, y luego «Es aquí».`;
    }

    const caja = $('#v-resultado');
    caja.replaceChildren();
    if (resultado) {
      caja.append(Object.assign(document.createElement('span'), { textContent: frase(resultado) }));
      if (resultado.solo) {
        const r = resultado;
        caja.append(Object.assign(document.createElement('button'), {
          type: 'button', textContent: `Hablarlo con ${bot.nombre}`,
          onclick: async () => { resultado = null; pintar(); await contar(r); },
        }));
      }
    } else if (entrenando) caja.textContent = 'Lo que ves es un ensayo con lo que sabe en este momento.';
    else if (modo === 'solo') caja.textContent = sabe ? 'Va con lo que ha entrenado.' : 'Aún no ha entrenado aquí: solo sabe ir derecho.';

    // Entrenamiento
    $('#e-ir').hidden = entrenando || Boolean(propuesta);
    $('#e-ir').disabled = $('#e-rondas').disabled = !ruedas;
    $('#e-rondas').parentElement.hidden = $('#e-ir').hidden;
    $('#e-parar').hidden = !entrenando;
    $('#e-olvidar').hidden = entrenando || Boolean(propuesta) || !aprendido();
    $('#e-decidir').hidden = !propuesta;
    $('#e-ir').textContent = aprendido() ? 'Seguir practicando' : 'Practicar';
    const donde = `«${ESCENARIOS[escenario].nombre}»`;
    let texto;
    if (entrenando) {
      const u = taller.va;
      texto = u ? `Ronda ${u.ronda} de ${taller.rondas}. ${numero(u.intentos)} intentos.` : 'Mirando qué sabe hacer ahora…';
    } else if (propuesta) {
      const { antes: a, ahora: b } = propuesta;
      // El examen son 100 sitios: por menos de cinco no se distingue de la suerte.
      const mejora = b.limpio - a.limpio;
      const veredicto = mejora >= 5 ? 'Ha mejorado.' : mejora > -5 ? 'Se ha quedado como estaba: mejor descartarlo.' : 'Ha empeorado: mejor descartarlo.';
      texto = `${veredicto} En sitios que no había visto, antes llegaba sin chocar ${a.limpio} de cada 100 veces y ahora ${b.limpio}.`;
    } else if (aprendido()) texto = `En ${donde} llega sin chocar ${aprendido().limpio} de cada 100 veces, tras ${numero(aprendido().intentos)} intentos.`;
    else texto = `En ${donde} aún no ha practicado.`;
    $('#e-estado').textContent = texto;
    sucio = true;
  }

  // --- Entrenar ---
  function ensayar() {
    semilla = 1 + Math.floor(Math.random() * 1e6);
    montar(); modo = 'ensayo';
  }
  function entrenar() {
    const hilo = new Worker('/entrenador.js', { type: 'module' }), rondas = Number($('#e-rondas').value);
    taller = { hilo, rondas, va: null, pesos: aprendido()?.pesos ?? null };
    const previos = aprendido()?.intentos ?? 0;
    hilo.onmessage = ({ data }) => {
      if (taller?.hilo !== hilo) return;
      if (data.progreso) {
        const { pesos: p, ...punto } = data.progreso;
        taller.pesos = p; taller.va = punto;
      } else {
        propuesta = { ...data.fin, intentos: previos + data.fin.intentos };
        dejarDeEntrenar();
        semilla = 0; montar();
      }
      pintar();
    };
    hilo.onerror = () => { dejarDeEntrenar(); pintar(); $('#e-estado').textContent = 'La práctica ha fallado. Recarga la página y prueba otra vez.'; };
    hilo.postMessage({ escenario, plano: IMPORTADOS.get(escenario), rondas, opciones: opciones(), pesos: aprendido()?.pesos ?? null, semilla: Math.floor(Math.random() * 1e6) });
    ensayar(); pintar();
  }
  function dejarDeEntrenar() {
    taller?.hilo.terminate();
    taller = null; parar();
  }

  // --- Enseñarle una orden ---
  async function aprender(datos) {
    const { frase } = leccion;
    if (!(await ensenarOrden({ frase, ...datos }))) return false;
    leccion = null; resultado = null;
    pintar();
    $('#v-resultado').textContent = `Aprendido. La próxima vez que oiga «${frase}», hará esto.`;
    return true;
  }
  $('#l-aqui').onclick = () => { const punto = { x: sim.x, y: sim.y }; parar(); aprender({ accion: 'ir_punto', punto, escenario }); };
  $('#l-accion').onchange = async (e) => {
    const accion = e.target.value;
    e.target.value = '';
    if (accion && await aprender({ accion })) api.hacer(accion);
  };
  $('#l-cancelar').onclick = () => { leccion = null; parar(); pintar(); };

  $('#e-ir').onclick = entrenar;
  $('#e-parar').onclick = () => { taller?.hilo.postMessage('parar'); $('#e-parar').disabled = true; };
  $('#e-ver').onclick = () => { semilla = 1 + Math.floor(Math.random() * 1e6); montar(); irSolo(); };
  $('#e-descartar').onclick = () => { propuesta = null; parar(); montar(); pintar(); };
  $('#e-guardar').onclick = async () => {
    const { pesos: p, antes: a, ahora: b, intentos } = propuesta, datosMov = { escenario, pesos: p, antes: a.limpio, limpio: b.limpio, intentos };
    if (!(await guardar(datosMov))) return;
    propuesta = null; pintar();
  };
  $('#e-olvidar').onclick = async () => { if (await guardar({ escenario, olvidar: true })) pintar(); };

  // --- Pantalla completa ---
  const estaCompleto = () => document.body.classList.contains('escenario-completo');
  function completo(si) {
    if (si === estaCompleto()) return;
    document.body.classList.toggle('escenario-completo', si);
    $('#v-completo').textContent = si ? 'Salir de pantalla completa' : 'Pantalla completa';
    // Se maximiza la página entera para que la videollamada siga flotando encima.
    // Si el navegador no deja, el escenario ocupa la ventana y ya está.
    if (si) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    sucio = true;
  }
  $('#v-completo').onclick = () => completo(!estaCompleto());
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) completo(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') completo(false); });

  // --- Mandos ---
  for (const [id, e] of Object.entries(ESCENARIOS)) $('#v-escenario').append(new Option(e.nombre, id));
  /** Suma a la lista un cuarto importado. */
  function sumar({ id, ...plano }) {
    if (!Object.hasOwn(ESCENARIOS, id)) $('#v-escenario').append(new Option(plano.nombre, id));
    registrarEscenario(id, plano);
  }
  $('#v-importar').onclick = () => $('#v-archivo').click();
  $('#v-archivo').onchange = async (e) => {
    const [archivo] = e.target.files;
    e.target.value = '';
    if (!archivo || taller || propuesta) return;
    const nuevo = await importar(archivo);
    if (!nuevo) return;
    sumar(nuevo);
    escenario = nuevo.id; semilla = 0; parar(); montar(); pintar();
  };
  $('#v-escenario').onchange = (e) => { escenario = e.target.value; semilla = 0; parar(); montar(); pintar(); };
  $('#v-gente').onsubmit = (e) => {
    e.preventDefault();
    if (taller) return;
    const campo = e.target.elements.nombre;
    anadirPersona(campo.value);
    campo.value = '';
  };
  $('#v-cambiar').onclick = () => { semilla = 1 + Math.floor(Math.random() * 1e6); parar(); montar(); pintar(); };
  $('#v-empezar').onclick = () => { parar(); montar(); pintar(); };
  $('#v-solo').onclick = () => { if (modo === 'solo') { parar(); pintar(); } else irSolo(); };
  $('#v-empujar').onclick = () => { empujar(sim, Math.random() < 0.5 ? 1 : -1); if (modo === 'quieto') modo = 'manual'; sucio = true; };
  $('#v-camara').onchange = (e) => { escena.mira.modo = e.target.value; escena.mira.cerca = 1; sucio = true; };
  $('#v-rayos').onchange = () => { sucio = true; };
  for (const b of document.querySelectorAll('#v-sitios button')) b.onclick = () => irSolo(sim.mundo.sitios[b.dataset.sitio]);

  const pulsar = (t) => { if (taller || !bot?.cuerpo.ruedas || sim.volcado) return; pulsadas.add(t); if (modo !== 'manual') { dejarPelota(); ruta = null; modo = 'manual'; paseo = 0; resultado = null; pintar(); } };
  for (const b of document.querySelectorAll('#v-mandos [data-tecla]')) {
    b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); pulsar(b.dataset.tecla); };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => pulsadas.delete(b.dataset.tecla);
    // Con teclado: mientras se mantiene pulsado Intro o espacio.
    b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pulsar(b.dataset.tecla); } };
    b.onkeyup = b.onblur = () => pulsadas.delete(b.dataset.tecla);
  }
  // Flechas y WASD solo con el foco en el dibujo: así no estorban al escribir ni al bajar por la página.
  lienzo.onkeydown = (e) => { const t = TECLAS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (t && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); pulsar(t); } };
  lienzo.onkeyup = (e) => pulsadas.delete(TECLAS[e.key.length === 1 ? e.key.toLowerCase() : e.key]);
  lienzo.onblur = () => pulsadas.clear();

  let dedo = null;
  lienzo.onpointerdown = (e) => { lienzo.setPointerCapture(e.pointerId); lienzo.focus(); dedo = { x: e.clientX, y: e.clientY, lejos: 0 }; };
  lienzo.onpointermove = (e) => {
    if (!dedo) return;
    const dx = e.clientX - dedo.x, dy = e.clientY - dedo.y;
    dedo = { x: e.clientX, y: e.clientY, lejos: dedo.lejos + Math.abs(dx) + Math.abs(dy) };
    if (dedo.lejos < 5) return;
    escena.mira.giro -= dx * 0.007;
    escena.mira.alto = Math.min(1.5, Math.max(0.15, escena.mira.alto + dy * 0.006));
    sucio = true;
  };
  lienzo.onpointercancel = () => { dedo = null; };
  lienzo.onpointerup = (e) => {
    const clic = dedo && dedo.lejos < 5;
    dedo = null;
    if (!clic || taller || !bot.cuerpo.ruedas) return;
    const r = lienzo.getBoundingClientRect(), p = escena.senalar(e.clientX - r.left, e.clientY - r.top);
    if (p && hueco(sim.mundo, p.x, p.y) > 0.13 && Math.abs(p.x) < sim.mundo.ancho / 2 && Math.abs(p.y) < sim.mundo.fondo / 2) { paseo = 0; irSolo(p); }
  };
  lienzo.addEventListener('wheel', (e) => {
    if (document.activeElement !== lienzo) return; // sin foco, la rueda del ratón baja por la página
    e.preventDefault();
    escena.mira.cerca = Math.min(1.8, Math.max(0.35, escena.mira.cerca * Math.exp(e.deltaY * 0.001))); sucio = true;
  }, { passive: false });
  new ResizeObserver(() => { sucio = true; }).observe(lienzo);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { sucio = true; });

  /** Las piezas del cuerpo pesan: se piden una vez y solo si hacen falta. */
  function cargarCuerpo(diseno) {
    if (!diseno || cuerpoPuesto === diseno) return;
    cuerpoPuesto = diseno;
    const s = Object.assign(document.createElement('script'), { src: `/cuerpos/${diseno}/visor-datos.js` });
    s.onload = () => { escena.ponerCuerpo(window.CUERPO); sucio = true; };
    document.head.append(s);
  }

  if (!escena) {
    $('#practica').replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Este navegador no puede mostrar 3D (WebGL 2).' }));
    $('#entrenar').hidden = true;
    return { mostrar() {}, ocultar() {}, hacer() {}, ensenar() {}, sumar() {}, donde: () => ({ escenario: 'casa' }) };
  }
  const api = {
    sumar: (plano) => sumar(plano),
    /** La ficha ha cambiado o se entra en la sala. */
    mostrar(ficha) {
      if (ficha.id !== bot?.id) {
        dejarDeEntrenar();
        propuesta = null; leccion = null; semilla = 0;
        bot = ficha; gente = leerGente(); montar(); pintarGente();
      }
      bot = ficha;
      $('#e-parar').disabled = false;
      cargarCuerpo(bot.diseno);
      ponerOjos(); pintar();
      if (!visible) { visible = true; antes = performance.now(); requestAnimationFrame(tic); }
    },
    ocultar() { completo(false); visible = false; pulsadas.clear(); },
    /** Dónde está ahora y cómo está montado: va con lo que se le dice. */
    donde: () => ({ escenario, semilla, ...(sim && { en: { x: sim.x, y: sim.y }, gente: (sim.mundo.gente ?? []).map(({ nombre, x, y }) => ({ nombre, x, y })) }) }),
    /** Lo que el bot ha decidido hacer al hablar con él. Nunca le cambia de escenario. */
    hacer(accion, punto) {
      if (taller || propuesta || !sim) return;
      mirada = null; cabecear = null; sucio = true;
      if (accion === 'mirar_persona') {
        if (!punto) return;
        parar();
        mirarA(gente.find((p) => Math.hypot(p.x - punto.x, p.y - punto.y) < 0.05) ?? punto);
        pintar();
        return;
      }
      // La cabeza se mueve aunque no tenga ruedas.
      if (MIRADA[accion] || GESTOS[accion]) {
        parar();
        if (MIRADA[accion]) mirada = MIRADA[accion];
        else cabecear = { tipo: accion, t: 0 };
        pintar();
        return;
      }
      if (!bot?.cuerpo.ruedas || accion === 'ninguna') return;
      leccion = null;
      if (accion === 'bailar') return moverse('baile');
      if (accion === 'girar') return moverse('giro');
      if (accion === 'ir_punto') {
        if (!punto) return;
        paseo = 0;
        irSolo(punto);
        ruta = {};
        return;
      }
      const pelota = Object.hasOwn(PELOTA, accion);
      // Los sitios y la pelota solo están en el cuarto.
      if ((SITIO[accion] || pelota) && escenario !== 'casa') return;
      paseo = accion === 'pasear' ? 3 : 0;
      if (pelota) {
        dejarPelota();
        if (sim.volcado) montar();
        const meta = sim.mundo.meta, { x, y } = sim.mundo.pelotas[0];
        // Para llevarla hace falta alguien: quien diga la respuesta o, si se le está enseñando, el más cercano.
        const cerca = (p) => Math.hypot(p.x - sim.x, p.y - sim.y);
        const hacia = accion !== 'traer_pelota' ? null : punto ?? [...gente].sort((a, b) => cerca(a) - cerca(b))[0];
        if (accion === 'traer_pelota' && !hacia) return;
        irSolo({ x, y }); // con meta, no lo devuelve a la salida
        juego = { quiere: PELOTA[accion], toques: 0, meta };
        if (hacia) {
          juego.hacia = { x: hacia.x, y: hacia.y };
          alLlegar = gente.find((p) => Math.hypot(p.x - hacia.x, p.y - hacia.y) < 0.05) ?? null;
        }
        return;
      }
      irSolo(SITIO[accion] ? sim.mundo.sitios[SITIO[accion]] : alAzar());
      // Paseando esquiva como al ir a un sitio enseñado: yendo derecho se queda encajado.
      if (accion === 'pasear') ruta = {};
    },
    /** Empieza la lección: a partir de aquí se le muestra qué hacer al oír esa frase. */
    ensenar(frase) {
      if (taller || propuesta || !bot?.cuerpo.ruedas) return;
      parar();
      if (sim.volcado) montar();
      leccion = { frase };
      resultado = null;
      pintar();
      $('#v-leccion').scrollIntoView({ block: 'nearest' });
    },
  };
  return api;
}
