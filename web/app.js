import { crearAula } from './aula-virtual.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let info; // rasgos, componentes, sucesos, voz...
let bot = null;
let sala = 'taller';
let ocupado = false;
let fase = null; // { texto, desde }: qué está haciendo el bot ahora mismo
let enEspera = null; // mensaje enviado que aún no tiene respuesta
let micro = null; // conversación por voz en marcha
let audio = null; // lo que está sonando
let parcial = ''; // lo que lleva dicho la respuesta que está llegando
let camara = null; // el vídeo de la cámara, si está encendida
let adjunta = null; // la foto elegida para enseñársela
// Las frases se dicen en orden según llegan. Cambiar de tanda descarta las que queden.
const voz = { tanda: 0, pendientes: 0, cola: Promise.resolve() };

/** Crea elementos sin innerHTML: lo que escriben personas y modelos es solo texto. */
function el(etiqueta, props = {}, ...hijos) {
  const nodo = Object.assign(document.createElement(etiqueta), props);
  nodo.append(...hijos.filter(Boolean));
  return nodo;
}
const boton = (texto, onclick, props = {}) => el('button', { type: 'button', textContent: texto, onclick, ...props });

async function pedir(ruta, opciones) {
  const r = await fetch(`/api/${ruta}`, opciones);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'No ha funcionado.');
  return r;
}
async function api(ruta, datos, method = datos ? 'POST' : 'GET') {
  const r = await pedir(ruta, {
    method,
    headers: datos ? { 'content-type': 'application/json' } : {},
    body: datos ? JSON.stringify(datos) : undefined,
  });
  return r.json();
}

function mostrarError(mensaje) {
  $('#error').textContent = mensaje;
  $('#error').hidden = !mensaje;
}

/** Como api(), pero la respuesta llega a trozos: una línea por frase y otra con la ficha. */
async function aTrozos(ruta, datos, alLlegar) {
  const r = await pedir(ruta, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
    body: JSON.stringify(datos),
  });
  const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  for (;;) {
    const { value, done } = await lector.read();
    if (done) return;
    const lineas = (resto + value).split('\n');
    resto = lineas.pop();
    for (const linea of lineas) if (linea) alLlegar(JSON.parse(linea));
  }
}

// --- Estado visible --------------------------------------------------------

function pintarEstado() {
  const segundos = fase ? Math.floor((Date.now() - fase.desde) / 1000) : 0;
  const texto = fase
    ? `${fase.texto}${segundos > 1 ? ` ${segundos} s` : ''}`
    : bot ? `${bot.nombre} está ${emocionActual().replace('timido', 'tímido')}` : '';
  for (const p of $$('[data-estado]')) {
    p.textContent = texto;
    p.classList.toggle('activo', Boolean(fase));
  }
  document.body.classList.toggle('pensando', Boolean(fase));
}
function ponerFase(texto) {
  fase = texto ? { texto, desde: Date.now() } : null;
  pintarEstado();
}
setInterval(() => fase && pintarEstado(), 500);

/** Ejecuta una operación mostrando errores y sin permitir dos a la vez. */
async function hacer(fn, texto) {
  if (ocupado) return false;
  ocupado = true;
  mostrarError('');
  if (texto) ponerFase(texto);
  pintar();
  try {
    await fn();
    return true;
  } catch (error) {
    mostrarError(error.message);
    return false;
  } finally {
    ocupado = false;
    enEspera = null;
    parcial = '';
    // Puede seguir hablando aunque ya haya terminado de pensar.
    if (texto) ponerFase(voz.pendientes ? `${bot.nombre} está hablando…` : null);
    pintar();
  }
}

const accion = (nombre, datos, texto) => hacer(async () => { bot = await api(`bots/${bot.id}/${nombre}`, datos); }, texto);

/** Decir algo o lanzar un suceso: cada frase se ve y se oye en cuanto llega. */
async function turno(nombre, datos, fase = 'está pensando') {
  if (ocupado) return false;
  callar();
  const { tanda } = voz;
  enEspera = datos.texto ?? null;
  const conVoz = $('#altavoz-pc').checked && info.voz.hablar;
  const bien = await hacer(async () => {
    let ficha;
    await aTrozos(`bots/${bot.id}/${nombre}`, { ...datos, voz: conVoz }, (llega) => {
      if (llega.error) throw new Error(llega.error);
      if (llega.fin) {
        ficha = llega.fin;
        return;
      }
      parcial = `${parcial} ${llega.frase}`.trim();
      if (llega.aviso) mostrarError(llega.aviso);
      if (tanda === voz.tanda) encolar(llega);
      pintar();
    });
    if (!ficha) throw new Error('La respuesta se ha cortado.');
    bot = ficha;
    // Lo que decide hacer al hablar, lo hace en el entorno virtual.
    if (nombre === 'hablar') aula.hacer(bot.charla.at(-1)?.accion ?? 'ninguna', bot.charla.at(-1)?.punto);
  }, `${bot.nombre} ${fase}…`);
  await voz.cola;
  return bien;
}

// --- Cámara, fotos y documentos ----------------------------------------------

/** La imagen que hay delante, reducida: la que se analiza y una miniatura. */
function foto() {
  const origen = adjunta ? $('#ojo-foto') : camara && $('#ojo-video');
  const ancho = origen?.naturalWidth || origen?.videoWidth;
  if (!ancho) return null;
  const alto = origen.naturalHeight || origen.videoHeight;
  const reducir = (max, calidad) => {
    const escala = Math.min(1, max / Math.max(ancho, alto));
    const lienzo = el('canvas', { width: Math.round(ancho * escala), height: Math.round(alto * escala) });
    lienzo.getContext('2d').drawImage(origen, 0, 0, lienzo.width, lienzo.height);
    return lienzo.toDataURL('image/jpeg', calidad);
  };
  return { foto: reducir(1024, 0.85).split(',')[1], mini: reducir(160, 0.7) };
}

function pintarOjo() {
  $('#ojo').hidden = !camara && !adjunta;
  $('#ojo-video').hidden = Boolean(adjunta) || !camara;
  $('#ojo-foto').hidden = !adjunta;
  $('#camara').setAttribute('aria-pressed', String(Boolean(camara)));
  $('#camara').textContent = camara ? 'Apagar cámara' : 'Cámara';
}

function cerrarOjo() {
  camara?.getTracks().forEach((t) => t.stop());
  camara = null;
  $('#ojo-video').srcObject = null;
  if (adjunta) URL.revokeObjectURL(adjunta);
  adjunta = null;
  pintarOjo();
}

async function encenderCamara() {
  if (camara) return cerrarOjo();
  cerrarOjo();
  let entrada;
  try {
    entrada = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } } });
  } catch {
    return mostrarError('No tengo permiso para usar la cámara, o no hay ninguna.');
  }
  camara = entrada;
  const video = $('#ojo-video');
  video.srcObject = entrada;
  pintarOjo();
  await video.play().catch(() => {});
}

async function adjuntar(archivo) {
  if (!archivo || !bot) return;
  if (!archivo.type.startsWith('image/')) {
    await accion('documento', { titulo: archivo.name, texto: textoDe(archivo, await archivo.text()), enChat: true }, 'Leyendo el documento…');
    return;
  }
  cerrarOjo();
  adjunta = URL.createObjectURL(archivo);
  const img = $('#ojo-foto');
  img.src = adjunta;
  try {
    await img.decode();
  } catch {
    cerrarOjo();
    return mostrarError('No puedo abrir esa imagen.');
  }
  pintarOjo();
}

/** Le enseña la foto: para preguntar qué es o para decirle quién o qué es. */
async function ensenarFoto(datos) {
  const imagen = foto();
  if (!imagen) return mostrarError('Todavía no hay imagen.');
  return turno('mirar', { ...imagen, ...datos }, 'está mirando');
}

// --- Voz -------------------------------------------------------------------

function callar() {
  voz.tanda++;
  audio?.pause();
  audio?.dispatchEvent(new Event('ended'));
  speechSynthesis.cancel();
}

function encolar(llega) {
  const { tanda } = voz;
  voz.pendientes++;
  voz.cola = voz.cola
    .then(() => (tanda === voz.tanda ? sonar(llega) : null))
    .catch((error) => mostrarError(error.message))
    .finally(() => {
      if (--voz.pendientes) return;
      document.body.classList.remove('hablando');
      ponerFase(ocupado ? `${bot.nombre} está pensando…` : null);
    });
}

function hablandoYa() {
  ponerFase(`${bot.nombre} está hablando…`);
  document.body.classList.add('hablando');
}

async function sonar({ frase, audio: datos }) {
  if (!$('#altavoz-pc').checked || !bot.cuerpo.altavoz) return;
  if (datos) {
    const bytes = Uint8Array.from(atob(datos), (c) => c.charCodeAt(0));
    audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
    audio.preservesPitch = false; // acelerar también sube el tono: voz de juguete
    audio.playbackRate = bot.voz.tono;
    const fin = new Promise((ok) => {
      audio.addEventListener('ended', ok, { once: true });
      audio.addEventListener('error', ok, { once: true });
    });
    await audio.play();
    hablandoYa();
    await fin;
    URL.revokeObjectURL(audio.src);
  } else if (!info.voz.hablar) {
    // Sin Piper: solo voces instaladas en el PC, para que el texto no salga de él.
    const instalada = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('es'));
    if (!instalada) return;
    const dicho = Object.assign(new SpeechSynthesisUtterance(frase), { voice: instalada, pitch: bot.voz.tono });
    hablandoYa();
    await new Promise((ok) => {
      dicho.onend = dicho.onerror = ok;
      speechSynthesis.speak(dicho);
    });
  }
}

/** Graba una frase: empieza al oír voz y corta tras un silencio. Null si nadie habla. */
function escucharFrase(entrada, analizador) {
  return new Promise((ok) => {
    const grabadora = new MediaRecorder(entrada);
    const trozos = [];
    const muestras = new Float32Array(analizador.fftSize);
    const inicio = Date.now();
    let ultimaVoz = 0;
    let ruido = 0.01;
    grabadora.ondataavailable = (e) => trozos.push(e.data);
    const reloj = setInterval(() => {
      analizador.getFloatTimeDomainData(muestras);
      const nivel = Math.sqrt(muestras.reduce((s, x) => s + x * x, 0) / muestras.length);
      const ahora = Date.now();
      if (ahora - inicio < 300) ruido = Math.max(0.005, Math.min(ruido, nivel));
      else if (nivel > Math.max(0.02, ruido * 3)) ultimaVoz = ahora;
      const fin = !micro || (ultimaVoz && ahora - ultimaVoz > 1200) || (!ultimaVoz && ahora - inicio > 12_000) || ahora - inicio > 30_000;
      if (fin) {
        clearInterval(reloj);
        grabadora.onstop = () => ok(micro && ultimaVoz ? new Blob(trozos, { type: grabadora.mimeType }) : null);
        grabadora.stop();
      }
    }, 100);
    grabadora.start();
  });
}

function dejarDeConversar() {
  if (!micro) return;
  micro.entrada.getTracks().forEach((t) => t.stop());
  micro.contexto.close();
  micro = null;
  callar();
  $('#conversar').textContent = 'Conversar con voz';
  $('#conversar').setAttribute('aria-pressed', 'false');
  if (fase?.texto === 'Te escucho…') ponerFase(null);
}

async function conversar() {
  if (micro) return dejarDeConversar();
  if (!info.voz.escuchar) info.voz = (await api('estado')).voz;
  if (!info.voz.escuchar) return mostrarError('El oído no está en marcha. Arráncalo con «docker compose up -d».');
  let entrada;
  try {
    entrada = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return mostrarError('No tengo permiso para usar el micrófono.');
  }
  const contexto = new AudioContext();
  const analizador = contexto.createAnalyser();
  contexto.createMediaStreamSource(entrada).connect(analizador);
  const sesion = { entrada, contexto, bot: bot.id };
  micro = sesion;
  $('#conversar').textContent = 'Dejar de conversar';
  $('#conversar').setAttribute('aria-pressed', 'true');

  try {
    // Escucha, entiende, contesta y vuelve a escuchar. Mientras habla no escucha.
    while (micro === sesion && bot?.id === sesion.bot && sala === 'aula') {
      ponerFase('Te escucho…');
      const grabado = await escucharFrase(entrada, analizador);
      if (!grabado || micro !== sesion) break;
      ponerFase('Entendiendo lo que has dicho…');
      const r = await pedir('oir', { method: 'POST', headers: { 'content-type': grabado.type }, body: grabado });
      const { texto } = await r.json();
      ponerFase(null);
      if (texto && micro === sesion && !(await turno('hablar', { texto: texto.slice(0, 500), ...foto() }))) break;
    }
  } catch (error) {
    mostrarError(error.message);
  } finally {
    if (micro === sesion) {
      dejarDeConversar();
      ponerFase(null);
    }
  }
}

// --- Pintado ---------------------------------------------------------------

const emocionActual = () => {
  const ultimo = bot?.charla.at(-1);
  return ultimo?.quien === 'bot' ? ultimo.emocion : 'tranquilo';
};

function pintarCara() {
  for (const cara of $$('[data-cara]')) {
    cara.dataset.emocion = emocionActual();
    cara.dataset.forma = bot.ojos.forma;
    cara.style.setProperty('--ojo', bot.ojos.color);
  }
}

function valoracion(m) {
  if (m.valorada) return el('small', { textContent: m.valorada > 0 ? 'Premiado' : 'Corregido' });
  const caja = el('div', { className: 'valorar' });
  const corregir = () => {
    const campo = el('input', { maxLength: 100, placeholder: '¿Qué debería haber dicho? (opcional)', ariaLabel: 'Corrección' });
    const form = el('form', { className: 'fila' }, campo, el('button', { textContent: 'Corregir' }));
    form.onsubmit = (e) => {
      e.preventDefault();
      accion('valorar', { mensaje: m.id, signo: -1, correccion: campo.value });
    };
    caja.replaceChildren(form);
    campo.focus();
  };
  caja.append(boton('Premiar', () => accion('valorar', { mensaje: m.id, signo: 1 })), boton('Corregir', corregir));
  return caja;
}

/** En el Aula, bajo la respuesta a algo que le han dicho: mostrarle cómo tenía que moverse. */
function ensenarMovimiento(m) {
  const i = bot.charla.indexOf(m);
  const dicho = bot.charla[i - 1];
  if (sala !== 'aula' || !bot.cuerpo.ruedas || dicho?.quien !== 'persona') return null;
  return boton('Enseñar movimiento', () => aula.ensenar(dicho.texto.slice(0, 120)), { className: m.porAprender ? 'principal' : 'suelto' });
}

function burbuja(m) {
  const li = el('li', { className: m.quien });
  if (m.foto) li.append(el('img', { src: m.foto, alt: 'Foto enseñada', className: 'mini' }));
  li.append(el('p', { textContent: m.sinVoz ? `(sin altavoz, solo lo piensa) ${m.texto}` : m.texto }));
  if (m.fuentes?.length) li.append(el('small', { className: 'nota', textContent: `Consultó: ${m.fuentes.join(', ')}` }));
  if (m.aviso) li.append(el('small', { textContent: m.aviso }));
  if (m.origen === 'ensayo') li.append(el('small', { className: 'chapa', textContent: 'ensayo' }));
  if (m.quien === 'bot' && !m.vista) {
    const caja = valoracion(m), ensenar = ensenarMovimiento(m);
    li.append(caja);
    // Va en la misma línea que las otras acciones, salvo cuando es justo lo que toca hacer.
    if (ensenar) (ensenar.className === 'suelto' && caja.className === 'valorar' ? caja : li).append(ensenar);
  }
  return li;
}

const esperando = () => el('li', { className: 'bot espera' }, el('span', { className: 'girador' }), el('span', { textContent: `${bot.nombre} está pensando…` }));

function pintarAula() {
  const mensajes = bot.charla.map(burbuja);
  if (enEspera !== null) mensajes.push(el('li', { className: 'persona' }, el('p', { textContent: enEspera })));
  if (parcial) mensajes.push(el('li', { className: 'bot' }, el('p', { textContent: parcial })));
  else if (enEspera !== null) mensajes.push(esperando());
  $('#charla').replaceChildren(...mensajes);
  $('#charla').scrollTop = $('#charla').scrollHeight;

  $('#barras').replaceChildren(...Object.entries(info.rasgos).map(([id, nombre]) =>
    el('label', { className: 'barra' }, el('span', { textContent: nombre }), el('b', { textContent: bot.rasgos[id] }),
      el('meter', { min: 0, max: 100, value: bot.rasgos[id] }))));

  $('#cambios').replaceChildren(...bot.cambios.slice(-4).reverse().map((c) =>
    el('li', {}, el('span', { textContent: `${info.rasgos[c.rasgo]} ${c.delta > 0 ? '+' : ''}${c.delta} · ${c.motivo}` }),
      boton('Deshacer', () => accion('deshacer', { id: c.id })))));

  $('#pendientes').replaceChildren(...(bot.pendientes.length ? bot.pendientes.map((p) => {
    const extra = p.rasgo ? ` (${info.rasgos[p.rasgo]} +${p.delta})` : '';
    const texto = p.documento ? `Guardar en la biblioteca «${p.documento.titulo}»` : `${p.recuerdo}${extra}`;
    return el('li', {}, el('span', { textContent: texto }),
      boton('Aprobar', () => accion('pendiente', { id: p.id, aprobar: true })),
      boton('Descartar', () => accion('pendiente', { id: p.id, aprobar: false })));
  }) : [el('li', { className: 'nota', textContent: 'Nada pendiente.' })]));

  const hace = { ir_punto: 'ir a un sitio', ir_puerta: 'ir a la puerta', ir_ventana: 'ir a la ventana', ir_base: 'ir a su base', ir_pelota: 'ir a la pelota', jugar_pelota: 'jugar con la pelota', pasear: 'pasear', ninguna: 'no moverse' };
  $('#vistos').replaceChildren(...(bot.vistos.length ? bot.vistos.slice().reverse().map((v) =>
    el('li', {},
      v.foto ? el('img', { src: v.foto, alt: '', className: 'mini' }) : null,
      el('span', { textContent: `${v.nombre} · ${v.tipo === 'persona' ? 'persona' : 'objeto'} · ${v.fotos} ${v.fotos === 1 ? 'foto' : 'fotos'}` }),
      boton('Olvidar', () => accion('visto', { olvidar: v.id }))))
    : [el('li', { className: 'nota', textContent: 'Nadie todavía. Enciende la cámara y enséñale algo.' })]));

  $('#ordenes').replaceChildren(...(bot.ordenes.length ? bot.ordenes.slice().reverse().map((o) =>
    el('li', {}, el('span', { textContent: `«${o.frase}» → ${hace[o.accion]}` }), boton('Olvidar', () => accion('orden', { olvidar: o.id }))))
    : [el('li', { className: 'nota', textContent: 'Ninguna todavía.' })]));

  $('#recuerdos').replaceChildren(...bot.recuerdos.slice().reverse().map((r) =>
    el('li', {}, el('span', { textContent: r.texto }), boton('Olvidar', () => accion('olvidar', { id: r.id })))));
}

function pintarBiblioteca() {
  $('#documentos').replaceChildren(...(bot.documentos.length ? bot.documentos.slice().reverse().map((d) => {
    const enlace = /^https?:\/\//.test(d.fuente)
      ? el('a', { href: d.fuente, target: '_blank', rel: 'noreferrer', textContent: 'origen' })
      : null;
    return el('li', {},
      el('span', { textContent: `${d.titulo} · ${d.caracteres.toLocaleString('es')} letras` }),
      enlace,
      boton('Borrar', () => accion('borrar-documento', { id: d.id })));
  }) : [el('li', { className: 'nota', textContent: 'Aún no ha leído nada.' })]));
}

const POSICION = { ir_puerta: ['calc(100% - 116px)', '39%'], ir_ventana: ['44%', '14%'], ir_base: ['5%', '70%'], pasear: ['30%', '55%'] };

function pintarMundo() {
  const ultimo = bot.charla.at(-1);
  // El robot se queda donde le llevó su último movimiento.
  const movido = bot.charla.findLast((m) => m.accion && m.accion !== 'ninguna');
  const [x, y] = POSICION[movido?.accion] ?? ['44%', '45%'];
  $('#robot').style.left = x;
  $('#robot').style.top = y;

  const reaccion = $('#reaccion');
  if (parcial) reaccion.replaceChildren(el('p', { textContent: parcial }));
  else if (ultimo?.origen !== 'ensayo') reaccion.replaceChildren(el('p', { textContent: 'Lanza un suceso y mira qué hace.' }));
  else if (ultimo.quien === 'mundo') reaccion.replaceChildren(el('p', { textContent: ultimo.texto }));
  else reaccion.replaceChildren(burbuja(ultimo));

  $('#piezas').replaceChildren(...Object.entries(info.componentes).map(([id, nombre]) => {
    const casilla = el('input', { type: 'checkbox', checked: bot.cuerpo[id] });
    casilla.onchange = () => hacer(async () => {
      bot = await api(`bots/${bot.id}`, { cuerpo: { [id]: casilla.checked } }, 'PUT');
      rellenarTaller();
    });
    return el('label', { className: 'pieza' }, casilla, nombre);
  }));
}

/** El visor 3D del bot, con sus ojos de ahora en las pantallas. */
function pintarCuerpo() {
  const visor = $('#visor');
  $('#sin-diseno').hidden = Boolean(bot.diseno);
  visor.hidden = !bot.diseno;
  $('#cableado').hidden = !bot.diseno;
  if (!bot.diseno) return;
  const esquema = `/cuerpos/${bot.diseno}/cableado.svg`;
  if ($('#cableado img').getAttribute('src') !== esquema) {
    $('#cableado img').src = esquema;
    $('#cableado a').href = esquema;
  }
  const ruta = `/cuerpos/${bot.diseno}/visor.html`;
  if (visor.getAttribute('src') !== ruta) visor.src = ruta; // al cargar se le mandan los ojos
  else mandarOjos();
}

function mandarOjos() {
  if (bot) $('#visor').contentWindow?.postMessage({ ojos: { ...bot.ojos, emocion: emocionActual() } }, location.origin);
}
$('#visor').addEventListener('load', mandarOjos);

const aula = crearAula({
  contar: (datos) => turno('practica', datos),
  guardar: (datos) => accion('movimiento', datos),
  ensenarOrden: (datos) => accion('orden', datos),
});

function pintar() {
  document.body.dataset.sala = sala;
  $('#titulo-pagina').textContent = $(`nav button[data-sala="${sala}"]`).textContent;
  for (const s of $$('main section')) s.hidden = s.id !== sala;
  for (const b of $$('nav button')) {
    b.setAttribute('aria-current', b.dataset.sala === sala ? 'page' : 'false');
    b.disabled = !bot && b.dataset.sala !== 'taller';
  }
  $('#titulo-ficha').textContent = bot ? `Diseño de ${bot.nombre}` : 'Diseña tu bot';
  pintarEstado();
  if (sala !== 'aula' || !bot) {
    aula.ocultar();
    if (camara || adjunta) cerrarOjo();
  }
  if (!bot) return;
  pintarCara();
  if (sala === 'aula') {
    pintarAula();
    aula.mostrar(bot);
  }
  if (sala === 'biblioteca') pintarBiblioteca();
  if (sala === 'mundo') pintarMundo();
  if (sala === 'cuerpo') pintarCuerpo();
}

// --- Taller ----------------------------------------------------------------

const REGLAS = ['No inventes cosas que no has percibido.', 'Habla con amabilidad.'];

function rellenarTaller() {
  const f = $('#ficha').elements;
  f.nombre.value = bot?.nombre ?? '';
  f.forma.value = bot?.ojos.forma ?? info.formas[0];
  f.color.value = bot?.ojos.color ?? '#1f2a37';
  f.hablante.value = bot?.voz.hablante ?? 1;
  f.diseno.value = bot?.diseno ?? '';
  f.tono.value = bot?.voz.tono ?? 1.15;
  f.reglas.value = (bot?.reglas ?? REGLAS).join('\n');
  f.contexto.value = bot?.contexto ?? '';
  for (const id of Object.keys(info.rasgos)) {
    f[`r-${id}`].value = bot?.base[id] ?? 50;
    f[`r-${id}`].nextElementSibling.value = f[`r-${id}`].value;
  }
  for (const id of Object.keys(info.componentes)) f[`c-${id}`].checked = bot?.cuerpo[id] ?? id !== 'internet';
}

function prepararTaller() {
  $('#ficha').elements.forma.append(...info.formas.map((x) => el('option', { value: x, textContent: x })));
  $('#ficha').elements.diseno.append(...info.disenos.map((x) => el('option', { value: x, textContent: x[0].toUpperCase() + x.slice(1) })));
  for (const [id, nombre] of Object.entries(info.rasgos)) {
    const rango = el('input', { type: 'range', name: `r-${id}`, min: 0, max: 100, value: 50 });
    const cifra = el('output', { value: '50' });
    rango.oninput = () => { cifra.value = rango.value; };
    $('#f-rasgos').append(el('label', { className: 'rango' }, el('span', { textContent: nombre }), rango, cifra));
  }
  $('#f-rasgos').append(el('p', { className: 'nota', textContent: `La experiencia puede mover cada rasgo ${info.margen} puntos como mucho.` }));
  for (const [id, nombre] of Object.entries(info.componentes)) {
    $('#f-cuerpo').append(el('label', { className: 'pieza' }, el('input', { type: 'checkbox', name: `c-${id}` }), nombre));
  }
}

$('#ficha').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const datos = {
    nombre: f.nombre.value,
    ojos: { forma: f.forma.value, color: f.color.value },
    voz: { hablante: Number(f.hablante.value), tono: Number(f.tono.value) },
    rasgos: Object.fromEntries(Object.keys(info.rasgos).map((id) => [id, Number(f[`r-${id}`].value)])),
    cuerpo: Object.fromEntries(Object.keys(info.componentes).map((id) => [id, f[`c-${id}`].checked])),
    reglas: f.reglas.value.split('\n'),
    contexto: f.contexto.value,
    diseno: f.diseno.value,
  };
  $('#guardado').textContent = '';
  const bien = await hacer(async () => {
    bot = bot ? await api(`bots/${bot.id}`, datos, 'PUT') : await api('bots', datos);
    await cargarLista();
  });
  if (bien) $('#guardado').textContent = 'Guardado';
};

// --- Biblioteca ------------------------------------------------------------

/** Quita las etiquetas de un HTML sin ejecutar nada de él. */
function textoDe(archivo, contenido) {
  if (!/\.html?$/i.test(archivo.name)) return contenido;
  const doc = new DOMParser().parseFromString(contenido, 'text/html');
  doc.querySelectorAll('script, style').forEach((n) => n.remove());
  return doc.body.textContent;
}

$('#archivos').onchange = async (e) => {
  for (const archivo of e.target.files) {
    const bien = await accion('documento', { titulo: archivo.name, texto: textoDe(archivo, await archivo.text()) }, 'Leyendo el documento…');
    if (!bien) break;
  }
  e.target.value = '';
};

$('#pegar').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  if (await accion('documento', { titulo: f.titulo.value, texto: f.texto.value }, 'Leyendo el texto…')) e.target.reset();
};

$('#pagina').onsubmit = async (e) => {
  e.preventDefault();
  if (await accion('pagina', { url: e.target.elements.texto.value }, 'Leyendo la página…')) e.target.reset();
};

// --- Arranque --------------------------------------------------------------

async function cargarLista() {
  const lista = await api('bots');
  $('#bots').replaceChildren(...lista.map((b) => el('option', { value: b.id, textContent: b.nombre })));
  if (bot) $('#bots').value = bot.id;
  else $('#bots').selectedIndex = -1;
  return lista;
}

async function abrir(id) {
  dejarDeConversar();
  cerrarOjo();
  callar();
  bot = await api(`bots/${id}`);
  $('#bots').value = id;
  rellenarTaller();
}

$('#bots').onchange = (e) => hacer(() => abrir(e.target.value));
$('#nuevo').onclick = () => {
  if (ocupado) return;
  dejarDeConversar();
  callar();
  bot = null;
  sala = 'taller';
  $('#bots').selectedIndex = -1;
  $('#guardado').textContent = '';
  rellenarTaller();
  pintar();
};
for (const b of $$('nav button')) {
  b.onclick = () => {
    if (b.dataset.sala !== 'aula') dejarDeConversar();
    sala = b.dataset.sala;
    pintar();
  };
}

$('#hablar').onsubmit = async (e) => {
  e.preventDefault();
  const campo = e.target.elements.texto;
  const texto = campo.value;
  if (ocupado) return;
  campo.value = '';
  // Con una foto elegida, lo que escribas va sobre ella; con la cámara, solo si preguntas por lo que hay.
  const bien = adjunta ? await ensenarFoto({ texto }) : await turno('hablar', { texto, ...foto() });
  if (!bien) campo.value = texto;
};
$('#camara').onclick = encenderCamara;
$('#adjuntar').onclick = () => $('#adjunto').click();
$('#adjunto').onchange = async (e) => {
  await adjuntar(e.target.files[0]);
  e.target.value = '';
};
$('#ojo-cerrar').onclick = cerrarOjo;
$('#ojo-mirar').onclick = () => ensenarFoto({});
$('#ojo-ensenar').onsubmit = async (e) => {
  e.preventDefault();
  const campo = e.target.elements.nombre;
  const nombre = campo.value.trim();
  if (!nombre) {
    mostrarError('Escribe primero cómo se llama.');
    return campo.focus();
  }
  if (await ensenarFoto({ ensenar: { nombre, tipo: e.submitter.value } })) campo.value = '';
};
$('#ensenar').onsubmit = async (e) => {
  e.preventDefault();
  const campo = e.target.elements.texto;
  if (await accion('ensenar', { texto: campo.value })) campo.value = '';
};
$('#conversar').onclick = conversar;
$('#altavoz-pc').onchange = (e) => { if (!e.target.checked) callar(); };

hacer(async () => {
  info = await api('estado');
  $('#cerebro').textContent = info.cerebro.tipo === 'ollama' ? `Cerebro: ${info.cerebro.modelo}` : 'Cerebro básico (sin modelo)';
  prepararTaller();
  $('#sucesos').append(...Object.entries(info.sucesos).map(([id, nombre]) => boton(nombre, () => turno('suceso', { suceso: id }))));
  const lista = await cargarLista();
  if (lista.length) {
    await abrir(lista[0].id);
    sala = 'aula';
  } else {
    rellenarTaller();
  }
});
