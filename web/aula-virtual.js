// Los mandos del entorno virtual: conducir, dejarle ir solo, entrenar y ver cómo va.
import { aPorLaPelota, aPunto, crearMundo, crearSim, decidir, empujar, enMeta, ESCENARIOS, estilo, hueco, IMPORTADOS, LIMITE, mirar, paso, registrarEscenario, VISTA } from './simulador.js';
import { crearEscena } from './escena.js';

const $ = (s) => document.querySelector(s);
const TECLAS = { ArrowUp: 'avanzar', w: 'avanzar', ArrowDown: 'atras', s: 'atras', ArrowLeft: 'izquierda', a: 'izquierda', ArrowRight: 'derecha', d: 'derecha' };
const SITIO = { ir_puerta: 'puerta', ir_ventana: 'ventana', ir_base: 'base' };
const PELOTA = { ir_pelota: 0, jugar_pelota: 3 }; // toques que le da
const PASO = 1 / 60;
const numero = (x, d = 0) => x.toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });

export function crearAula({ contar, guardar, ensenarOrden, importar }) {
  const lienzo = $('#v-lienzo'), escena = crearEscena(lienzo);
  let bot = null, visible = false, cuerpoPuesto = null;
  let escenario = 'casa', semilla = 0, sim = null;
  let modo = 'quieto'; // quieto, manual, solo o ensayo (mientras entrena)
  let orden = { avance: 0, giro: 0 }, pasos = 0, sobra = 0, antes = 0, sucio = true;
  let rastro = [], rayos = null, resultado = null, paseo = 0, gesto = null;
  let taller = null; // entrenamiento en marcha: { hilo, curva, pesos }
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
    rastro = []; resultado = null; gesto = null; juego = null; ruta = null; orden = { avance: 0, giro: 0 };
    sucio = true;
  }
  function parar() { dejarPelota(); ruta = null; modo = 'quieto'; paseo = 0; orden = { avance: 0, giro: 0 }; pulsadas.clear(); }
  // Al dejar la pelota, la meta vuelve a ser la de antes.
  function dejarPelota() { if (juego) sim.mundo.meta = juego.meta; juego = null; }

  function irSolo(meta) {
    dejarPelota();
    ruta = null;
    if (!sim || sim.volcado) montar();
    if (meta) sim.mundo.meta = { x: meta.x, y: meta.y, nombre: meta.nombre, radio: sim.mundo.meta.radio };
    else if (enMeta(sim)) montar(true);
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

  function acabar(llego) {
    if (modo === 'ensayo') { ensayar(); return; }
    if (llego && paseo > 1) { paseo--; irSolo(alAzar()); ruta = {}; return; }
    resultado = { escenario, llego, choques: sim.choques, segundos: Math.round(sim.tiempo * 10) / 10, volcado: sim.volcado, solo: modo === 'solo' && !juego && !leccion, juego: juego && { ...juego } };
    gesto = sim.volcado || !llego ? 'triste' : 'alegre';
    parar(); ponerOjos(); pintar();
  }

  // --- Tiempo ---
  function tic(ahora) {
    if (!visible) return;
    requestAnimationFrame(tic);
    sobra = Math.min(0.1, sobra + (ahora - antes) / 1000); antes = ahora;
    const quieto = modo === 'quieto' && !sim.v && !sim.w && !sim.balanceo && !sim.balanceoV && sim.mundo.pelotas.every((p) => !p.vx && !p.vy);
    if (quieto) sobra = 0;
    for (; sobra >= PASO; sobra -= PASO) {
      if (pasos++ % 3 === 0) mandar();
      const choques = sim.choques;
      paso(sim, orden, PASO);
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
    escena.dibujar(sim, { fondo, rastro, rayos: $('#v-rayos').checked && bot.cuerpo.camara ? rayos : null });
    datos();
  }

  function mandar() {
    if (modo === 'manual') {
      // Con rampa: un robot no pasa de parado a tope de golpe.
      const quiere = { avance: pulsadas.has('avanzar') - pulsadas.has('atras'), giro: pulsadas.has('izquierda') - pulsadas.has('derecha') };
      for (const k of ['avance', 'giro']) orden[k] += (quiere[k] - orden[k]) * (quiere[k] ? 0.3 : 0.5);
      if (!pulsadas.size && Math.abs(orden.avance) + Math.abs(orden.giro) < 0.02) { orden = { avance: 0, giro: 0 }; modo = 'quieto'; }
    } else if (modo === 'quieto') orden = { avance: 0, giro: 0 };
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
    $('#e-ir').textContent = aprendido() ? 'Seguir entrenando' : 'Entrenar';
    const donde = `«${ESCENARIOS[escenario].nombre}»`;
    let texto;
    if (entrenando) {
      const u = taller.curva.at(-1);
      texto = u ? `Ronda ${u.ronda} de ${taller.rondas}. ${numero(u.intentos)} intentos.` : 'Mirando qué sabe hacer ahora…';
    } else if (propuesta) {
      const { antes: a, ahora: b } = propuesta;
      texto = `En sitios que no había visto, antes llegaba sin chocar ${a.limpio} de cada 100 veces y ahora ${b.limpio}.${b.limpio <= a.limpio ? ' No ha mejorado: mejor descartarlo.' : ''}`;
    } else if (aprendido()) texto = `En ${donde} llega sin chocar ${aprendido().limpio} de cada 100 veces, tras ${numero(aprendido().intentos)} intentos.`;
    else texto = `En ${donde} aún no ha entrenado.`;
    $('#e-estado').textContent = texto;
    curva(taller?.curva ?? propuesta?.curva);
    sucio = true;
  }

  // --- Curva de aprendizaje ---
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tipo, atributos, texto) => {
    const n = document.createElementNS(NS, tipo);
    for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
    if (texto !== undefined) n.textContent = texto;
    return n;
  };
  function curva(puntos) {
    const caja = $('#e-curva');
    caja.hidden = !(puntos?.length > 1);
    if (caja.hidden) return;
    const total = Math.max(puntos.at(-1).ronda, taller?.rondas ?? 0), W = 340, H = 150, x0 = 38, x1 = W - 10, y0 = H - 24, y1 = 10;
    const x = (r) => x0 + (x1 - x0) * r / total, y = (v) => y0 - (y0 - y1) * v / 100;
    const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `De ${puntos[0].limpio} a ${puntos.at(-1).limpio} por ciento de llegadas sin chocar` });
    for (const v of [0, 50, 100]) g.append(svg('line', { x1: x0, x2: x1, y1: y(v), y2: y(v), class: 'guia' }), svg('text', { x: x0 - 6, y: y(v) + 4, 'text-anchor': 'end' }, `${v} %`));
    g.append(svg('text', { x: x0, y: H - 6 }, 'Ronda 0'), svg('text', { x: x1, y: H - 6, 'text-anchor': 'end' }, `Ronda ${total}`));
    g.append(svg('polyline', { points: puntos.map((p) => `${x(p.ronda)},${y(p.limpio)}`).join(' '), class: 'linea' }));
    const marca = svg('g', { class: 'marca' }), raya = svg('line', { y1, y2: y0, class: 'guia' }), bolita = svg('circle', { r: 4 }), rotulo = svg('text', { y: y1 + 10 });
    marca.append(raya, bolita, rotulo); g.append(marca);
    const senalar = (p) => {
      bolita.setAttribute('cx', x(p.ronda)); bolita.setAttribute('cy', y(p.limpio));
      raya.setAttribute('x1', x(p.ronda)); raya.setAttribute('x2', x(p.ronda));
      const derecha = x(p.ronda) > W / 2;
      rotulo.setAttribute('x', x(p.ronda) + (derecha ? -8 : 8)); rotulo.setAttribute('text-anchor', derecha ? 'end' : 'start');
      rotulo.setAttribute('y', p.limpio > 70 ? y0 - 8 : y1 + 10);
      rotulo.textContent = `Ronda ${p.ronda}: ${p.limpio} %`;
    };
    senalar(puntos.at(-1));
    g.onpointermove = (e) => {
      const r = g.getBoundingClientRect(), quiere = ((e.clientX - r.left) / r.width * W - x0) / (x1 - x0) * total;
      senalar(puntos.reduce((a, b) => (Math.abs(b.ronda - quiere) < Math.abs(a.ronda - quiere) ? b : a)));
    };
    g.onpointerleave = () => senalar(puntos.at(-1));
    $('#e-dibujo').replaceChildren(g);
    $('#e-tabla').replaceChildren(...puntos.map((p) => {
      const tr = document.createElement('tr');
      tr.append(...[p.ronda, `${p.limpio} %`].map((t) => Object.assign(document.createElement('td'), { textContent: t })));
      return tr;
    }));
  }

  // --- Entrenar ---
  function ensayar() {
    semilla = 1 + Math.floor(Math.random() * 1e6);
    montar(); modo = 'ensayo';
  }
  function entrenar() {
    const hilo = new Worker('/entrenador.js', { type: 'module' }), rondas = Number($('#e-rondas').value);
    taller = { hilo, rondas, curva: [], pesos: aprendido()?.pesos ?? null };
    const previos = aprendido()?.intentos ?? 0;
    hilo.onmessage = ({ data }) => {
      if (taller?.hilo !== hilo) return;
      if (data.progreso) {
        const { pesos: p, ...punto } = data.progreso;
        taller.pesos = p; taller.curva.push(punto);
      } else {
        propuesta = { ...data.fin, intentos: previos + data.fin.intentos, curva: taller.curva };
        dejarDeEntrenar();
        semilla = 0; montar();
      }
      pintar();
    };
    hilo.onerror = () => { dejarDeEntrenar(); pintar(); $('#e-estado').textContent = 'El entrenamiento ha fallado. Recarga la página y prueba otra vez.'; };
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
        bot = ficha; montar();
      }
      bot = ficha;
      $('#e-parar').disabled = false;
      cargarCuerpo(bot.diseno);
      ponerOjos(); pintar();
      if (!visible) { visible = true; antes = performance.now(); requestAnimationFrame(tic); }
    },
    ocultar() { completo(false); visible = false; pulsadas.clear(); },
    /** Dónde está ahora y cómo está montado: va con lo que se le dice. */
    donde: () => ({ escenario, semilla, ...(sim && { en: { x: sim.x, y: sim.y } }) }),
    /** Lo que el bot ha decidido hacer al hablar con él. Nunca le cambia de escenario. */
    hacer(accion, punto) {
      if (taller || propuesta || !bot?.cuerpo.ruedas || accion === 'ninguna') return;
      leccion = null;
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
        irSolo({ x, y }); // con meta, no lo devuelve a la salida
        juego = { quiere: PELOTA[accion], toques: 0, meta };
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
