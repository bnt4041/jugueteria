const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let info; // rasgos, componentes, sucesos...
let bot = null;
let sala = 'taller';
let ocupado = false;

/** Crea elementos sin innerHTML: lo que escriben personas y modelos es solo texto. */
function el(etiqueta, props = {}, ...hijos) {
  const nodo = Object.assign(document.createElement(etiqueta), props);
  nodo.append(...hijos.filter(Boolean));
  return nodo;
}
const boton = (texto, onclick, props = {}) => el('button', { type: 'button', textContent: texto, onclick, ...props });

async function api(ruta, datos, method = datos ? 'POST' : 'GET') {
  const r = await fetch(`/api/${ruta}`, {
    method,
    headers: datos ? { 'content-type': 'application/json' } : {},
    body: datos ? JSON.stringify(datos) : undefined,
  });
  const cuerpo = await r.json();
  if (!r.ok) throw new Error(cuerpo.error);
  return cuerpo;
}

/** Ejecuta una operación mostrando errores y sin permitir dos a la vez. */
async function hacer(fn) {
  if (ocupado) return false;
  ocupado = true;
  document.body.classList.add('pensando');
  $('#error').hidden = true;
  try {
    await fn();
    return true;
  } catch (error) {
    $('#error').textContent = error.message;
    $('#error').hidden = false;
    return false;
  } finally {
    ocupado = false;
    document.body.classList.remove('pensando');
    pintar();
  }
}

const accion = (nombre, datos) => hacer(async () => { bot = await api(`bots/${bot.id}/${nombre}`, datos); });

// --- Pintado ---------------------------------------------------------------

const ultimaRespuesta = () => bot?.charla.findLast((m) => m.quien === 'bot');

function pintarCara() {
  const ultimo = bot?.charla.at(-1);
  const emocion = ultimo?.quien === 'bot' ? ultimo.emocion : 'tranquilo';
  for (const cara of $$('[data-cara]')) {
    cara.dataset.emocion = emocion;
    cara.dataset.forma = bot.ojos.forma;
    cara.style.setProperty('--ojo', bot.ojos.color);
  }
  $('[data-estado]').textContent = `${bot.nombre} está ${emocion.replace('timido', 'tímido')}`;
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

function burbuja(m) {
  const li = el('li', { className: m.quien });
  li.append(el('p', { textContent: m.sinVoz ? `(sin altavoz, solo lo piensa) ${m.texto}` : m.texto }));
  if (m.aviso) li.append(el('small', { textContent: m.aviso }));
  if (m.origen === 'ensayo') li.append(el('small', { className: 'chapa', textContent: 'ensayo' }));
  if (m.quien === 'bot') li.append(valoracion(m));
  return li;
}

function pintarAula() {
  $('#charla').replaceChildren(...bot.charla.map(burbuja));
  $('#charla').scrollTop = $('#charla').scrollHeight;

  $('#barras').replaceChildren(...Object.entries(info.rasgos).map(([id, nombre]) =>
    el('label', { className: 'barra' }, el('span', { textContent: nombre }), el('b', { textContent: bot.rasgos[id] }),
      el('meter', { min: 0, max: 100, value: bot.rasgos[id] }))));

  $('#cambios').replaceChildren(...bot.cambios.slice(-4).reverse().map((c) =>
    el('li', {}, el('span', { textContent: `${info.rasgos[c.rasgo]} ${c.delta > 0 ? '+' : ''}${c.delta} · ${c.motivo}` }),
      boton('Deshacer', () => accion('deshacer', { id: c.id })))));

  $('#pendientes').replaceChildren(...(bot.pendientes.length ? bot.pendientes.map((p) => {
    const extra = p.rasgo ? ` (${info.rasgos[p.rasgo]} +${p.delta})` : '';
    return el('li', {}, el('span', { textContent: `${p.recuerdo}${extra}` }),
      boton('Aprobar', () => accion('pendiente', { id: p.id, aprobar: true })),
      boton('Descartar', () => accion('pendiente', { id: p.id, aprobar: false })));
  }) : [el('li', { className: 'nota', textContent: 'Nada pendiente.' })]));

  $('#recuerdos').replaceChildren(...bot.recuerdos.slice().reverse().map((r) =>
    el('li', {}, el('span', { textContent: r.texto }), boton('Olvidar', () => accion('olvidar', { id: r.id })))));
}

const POSICION = { ir_puerta: ['calc(100% - 116px)', '39%'], ir_ventana: ['44%', '14%'], ir_base: ['5%', '70%'], pasear: ['30%', '55%'] };

function pintarMundo() {
  const respuesta = ultimaRespuesta();
  const ultimo = bot.charla.at(-1);
  // El robot se queda donde le llevó su último movimiento.
  const movido = bot.charla.findLast((m) => m.accion && m.accion !== 'ninguna');
  const [x, y] = POSICION[movido?.accion] ?? ['44%', '45%'];
  $('#robot').style.left = x;
  $('#robot').style.top = y;

  const reaccion = $('#reaccion');
  if (ultimo?.origen !== 'ensayo') reaccion.replaceChildren(el('p', { textContent: 'Lanza un suceso y mira qué hace.' }));
  else if (ultimo.quien === 'mundo') reaccion.replaceChildren(el('p', { textContent: ultimo.texto }));
  else reaccion.replaceChildren(burbuja(respuesta));

  $('#piezas').replaceChildren(...Object.entries(info.componentes).map(([id, nombre]) => {
    const casilla = el('input', { type: 'checkbox', checked: bot.cuerpo[id] });
    casilla.onchange = () => hacer(async () => {
      bot = await api(`bots/${bot.id}`, { cuerpo: { [id]: casilla.checked } }, 'PUT');
      rellenarTaller();
    });
    return el('label', { className: 'pieza' }, casilla, nombre);
  }));
}

function pintar() {
  for (const s of $$('main section')) s.hidden = s.id !== sala;
  for (const b of $$('nav button')) {
    b.setAttribute('aria-current', b.dataset.sala === sala ? 'page' : 'false');
    b.disabled = !bot && b.dataset.sala !== 'taller';
  }
  $('#titulo-ficha').textContent = bot ? `Diseño de ${bot.nombre}` : 'Diseña tu bot';
  if (!bot) return;
  pintarCara();
  if (sala === 'aula') pintarAula();
  if (sala === 'mundo') pintarMundo();
}

// --- Taller ----------------------------------------------------------------

function rellenarTaller() {
  const f = $('#ficha').elements;
  f.nombre.value = bot?.nombre ?? '';
  f.forma.value = bot?.ojos.forma ?? info.formas[0];
  f.color.value = bot?.ojos.color ?? '#1f2a37';
  f.reglas.value = (bot?.reglas ?? ['No inventes cosas que no has percibido.', 'Habla con amabilidad.']).join('\n');
  for (const id of Object.keys(info.rasgos)) {
    f[`r-${id}`].value = bot?.base[id] ?? 50;
    f[`r-${id}`].nextElementSibling.value = f[`r-${id}`].value;
  }
  for (const id of Object.keys(info.componentes)) f[`c-${id}`].checked = bot?.cuerpo[id] ?? true;
}

function prepararTaller() {
  $('#ficha').elements.forma.append(...info.formas.map((x) => el('option', { value: x, textContent: x })));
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
    rasgos: Object.fromEntries(Object.keys(info.rasgos).map((id) => [id, Number(f[`r-${id}`].value)])),
    cuerpo: Object.fromEntries(Object.keys(info.componentes).map((id) => [id, f[`c-${id}`].checked])),
    reglas: f.reglas.value.split('\n'),
  };
  $('#guardado').textContent = '';
  const bien = await hacer(async () => {
    bot = bot ? await api(`bots/${bot.id}`, datos, 'PUT') : await api('bots', datos);
    await cargarLista();
  });
  if (bien) $('#guardado').textContent = 'Guardado';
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
  bot = await api(`bots/${id}`);
  $('#bots').value = id;
  rellenarTaller();
}

$('#bots').onchange = (e) => hacer(() => abrir(e.target.value));
$('#nuevo').onclick = () => {
  if (ocupado) return;
  bot = null;
  sala = 'taller';
  $('#bots').selectedIndex = -1;
  $('#guardado').textContent = '';
  rellenarTaller();
  pintar();
};
for (const b of $$('nav button')) b.onclick = () => { sala = b.dataset.sala; pintar(); };

for (const [id, nombre] of [['#hablar', 'hablar'], ['#ensenar', 'ensenar']]) {
  $(id).onsubmit = async (e) => {
    e.preventDefault();
    const campo = e.target.elements.texto;
    if (await accion(nombre, { texto: campo.value })) campo.value = '';
  };
}

hacer(async () => {
  info = await api('estado');
  $('#cerebro').textContent = info.cerebro.tipo === 'ollama' ? `Cerebro: ${info.cerebro.modelo}` : 'Cerebro básico (sin modelo)';
  prepararTaller();
  $('#sucesos').append(...Object.entries(info.sucesos).map(([id, nombre]) => boton(nombre, () => accion('suceso', { suceso: id }))));
  const lista = await cargarLista();
  if (lista.length) {
    await abrir(lista[0].id);
    sala = 'aula';
  } else {
    rellenarTaller();
  }
});
