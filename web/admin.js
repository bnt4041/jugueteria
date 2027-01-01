// Lo del administrador: la IA, lo que gasta, lo que ha hecho cada cual y traer un bot entrenado en otra parte.
const $ = (s) => document.querySelector(s);

const cuando = (fecha) => (fecha ? new Date(fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'sin dato');

/** Una entrada del diario, contada: qué le dijeron y qué hizo él. */
function contar(e) {
  if (e.respuesta !== undefined) return [e.origen === 'ensayo' ? 'Ensayo' : 'Dijo', e.entrada, e.respuesta];
  if (e.conoce) return ['Le enseñó', `${e.tipo === 'persona' ? 'a' : 'qué es'} ${e.conoce}`];
  if (e.documento) return ['Añadió un documento', e.documento];
  if (e.ensenanza) return ['Le enseñó un recuerdo', e.ensenanza];
  if (e.orden) return ['Le enseñó una orden', e.orden];
  if (e.sesion) return ['Terminó una sesión de entreno', e.sesion];
  if (e.valoracion !== undefined) return [e.valoracion > 0 ? 'Premió una respuesta' : 'Corrigió una respuesta', e.correccion ?? ''];
  if (e.interpretado) return [e.acierto ? 'Confirmó un cambio' : 'Rechazó un cambio', e.interpretado];
  if (e.movimiento) return [e.olvidado ? 'Olvidó lo entrenado' : 'Guardó un entrenamiento', e.movimiento];
  return ['Otra cosa', ''];
}

const decimal = (n) => n.toLocaleString('es-ES');
const numero = (n) => n.toLocaleString('es-ES', { maximumFractionDigits: 0 });
const dolares = (n) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: n && n < 1 ? 4 : 2 })} $`;

/** El coste de unas cuentas, diciendo lo que no se sabe. */
function coste(c) {
  if (!c.sinPrecio) return dolares(c.coste);
  return c.sinPrecio === c.llamadas ? 'sin precio' : `${dolares(c.coste)} (${numero(c.sinPrecio)} ${c.sinPrecio === 1 ? 'llamada' : 'llamadas'} sin precio)`;
}

const sumar = (filas) => filas.reduce((s, f) => {
  for (const k of ['respuestas', 'llamadas', 'entrada', 'salida', 'coste', 'sinPrecio']) s[k] += f[k];
  return s;
}, { respuestas: 0, llamadas: 0, entrada: 0, salida: 0, coste: 0, sinPrecio: 0 });

/** Sumadas por lo que diga `de`, con lo que más cuesta primero. */
function agrupar(filas, de) {
  const grupos = new Map();
  for (const f of filas) grupos.set(de(f), [...(grupos.get(de(f)) ?? []), f]);
  return [...grupos].map(([nombre, suyas]) => [nombre, sumar(suyas)])
    .sort(([, a], [, b]) => b.coste - a.coste || b.llamadas - a.llamadas);
}

/** Una celda de CSV que la hoja de cálculo no tome por una fórmula. */
const celda = (v) => {
  const texto = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
  return `"${(/^[=+\-@]/.test(texto) ? `'${texto}` : texto).replaceAll('"', '""')}"`;
};

export function crearAdmin({ api, el, boton, mostrarError, bots, alImportar, alCambiarIa }) {
  let registros = { personas: [], bots: [], entradas: [] };
  let reloj = null;
  let ultima = null; // lo último que ha dicho el servidor de la IA
  const listas = new Set(); // proveedores cuya lista de modelos ya se ha pedido

  const intentar = async (fn) => {
    mostrarError('');
    try {
      await fn();
    } catch (error) {
      mostrarError(error.message);
    }
  };

  // --- IA --------------------------------------------------------------------

  const proveedor = (id) => ultima.proveedores.find((p) => p.id === id);
  const opcion = (value, textContent, props = {}) => el('option', { value, textContent, ...props });
  /** Los proveedores que se pueden elegir: los que no tienen clave salen apagados. */
  const opcionesDeFuera = () => ultima.proveedores.map((p) => opcion(p.id, p.listo ? p.nombre : `${p.nombre} (sin clave)`, { disabled: !p.listo }));

  /** Los modelos que ofrece un proveedor, para escribirlos sin equivocarse. */
  async function pedirLista(id) {
    if (listas.has(id) || !proveedor(id)?.listo) return;
    listas.add(id);
    try {
      const { modelos } = await api(`admin/lista/${id}`);
      $(`#lista-${id}`).replaceChildren(...modelos.map((m) => opcion(m, m)));
    } catch (error) {
      listas.delete(id);
      mostrarError(`${proveedor(id).nombre}: ${error.message}`);
    }
  }

  function pintarDescarga(descarga) {
    const nota = $('#ia-descarga');
    clearTimeout(reloj);
    nota.hidden = !descarga;
    const ocupada = Boolean(descarga && !descarga.fin);
    for (const b of document.querySelectorAll('#ia-bajar button, #ia-catalogo button')) b.disabled = ocupada;
    if (!descarga) return;
    nota.textContent = descarga.error ? `No se ha podido descargar ${descarga.nombre}: ${descarga.error}`
      : descarga.fin ? `${descarga.nombre} descargado.`
        : `Descargando ${descarga.nombre}: ${descarga.por} %`;
    // Al terminar se vuelve a pedir todo, para que salga en la lista.
    if (ocupada) reloj = setTimeout(() => !$('#ia').hidden && intentar(async () => pintarIa(await api('admin/ia'), false)), 2000);
  }

  const descargar = (nombre) => intentar(async () => pintarDescarga((await api('admin/modelo', { nombre })).descarga));

  /** Avisa de a dónde va lo que se diga, y enseña el modelo de fuera solo si hace falta. */
  function pintarEleccion() {
    const f = $('#ia-ajustes').elements;
    const de = proveedor(f.proveedor.value);
    $('#ia-externo').hidden = !de;
    f.externo.required = Boolean(de);
    f.externo.setAttribute('list', de ? `lista-${de.id}` : '');
    $('#ia-aviso').hidden = !de;
    if (de) {
      $('#ia-aviso').textContent = `Lo que se diga a los robots, sus recuerdos y sus documentos saldrán de este servidor hacia ${de.nombre} (${de.donde}). Las fotos y la voz, no.`;
      pedirLista(de.id);
    }
  }

  function pintarModelos(ia) {
    $('#ia-memoria').textContent = `Memoria libre ahora: ${decimal(ia.memoria.libre)} GB de ${decimal(ia.memoria.total)}. Un modelo ocupa al menos lo que pesa, y puede cargarse dos veces.`;
    $('#ia-modelos').replaceChildren(...ia.modelos.map((m) => el('li', {},
      el('span', { textContent: m.nombre }),
      el('small', { textContent: `${decimal(m.gb)} GB` }),
      boton('Borrar', () => confirm(`¿Borro ${m.nombre} del servidor?`) && intentar(async () => {
        pintarIa(await api('admin/borrar-modelo', { nombre: m.nombre }), false);
      })))));
    // El «latest» de llama3.2 es el de 3b del catálogo.
    const hay = new Set(ia.modelos.map((m) => (m.nombre === 'llama3.2:latest' ? 'llama3.2:3b' : m.nombre)));
    $('#ia-catalogo').replaceChildren(...ia.catalogo.filter((m) => !hay.has(m.nombre)).map((m) => el('li', {},
      el('span', {}, el('b', { textContent: m.nombre }), ` ${decimal(m.gb)} GB. ${m.para}`),
      boton('Descargar', () => descargar(m.nombre)))));
  }

  /** La tarjeta de cada proveedor: su clave, su dirección si la pide y una prueba. */
  function pintarProveedores(ia) {
    const abiertos = new Set([...document.querySelectorAll('#ia-proveedores details[open]')].map((d) => d.dataset.id));
    $('#ia-proveedores').replaceChildren(...ia.proveedores.map((p) => {
      const clave = el('input', { type: 'password', name: 'clave', autocomplete: 'new-password', placeholder: p.final ? 'Escribe otra para cambiarla' : 'Clave de API' });
      clave.setAttribute('aria-label', `Clave de ${p.nombre}`);
      const url = p.pideUrl ? el('input', { type: 'url', name: 'url', value: p.url, placeholder: 'http://192.168.1.20:1234/v1' }) : null;
      url?.setAttribute('aria-label', 'Dirección del servidor');
      const modelo = el('input', { name: 'modelo', autocomplete: 'off', placeholder: 'Modelo', value: ia.sugeridos[p.id] });
      modelo.setAttribute('list', `lista-${p.id}`);
      modelo.setAttribute('aria-label', `Modelo de ${p.nombre}`);
      const nota = el('p', { className: 'nota', role: 'status' });
      const guardar = (cuerpo) => intentar(async () => {
        listas.delete(p.id);
        pintarIa(await api(`admin/claves/${p.id}`, cuerpo), false);
        pedirLista(p.id);
      });
      const formulario = el('form', {},
        url,
        el('div', { className: 'fila' }, clave, el('button', { type: 'submit', textContent: 'Guardar' }),
          p.final || p.url ? boton('Quitar', () => confirm(`¿Quito la clave de ${p.nombre}?`) && guardar({ quitar: true })) : null),
        el('div', { className: 'fila' }, modelo, boton('Probar', () => intentar(async () => {
          nota.textContent = 'Preguntando…';
          try {
            const r = await api('admin/probar', { proveedor: p.id, modelo: modelo.value });
            nota.textContent = `Ha contestado en ${(r.ms / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} s: «${r.texto}»`;
          } catch (error) {
            nota.textContent = error.message;
          }
        }))),
        nota);
      formulario.onsubmit = (e) => {
        e.preventDefault();
        guardar({ clave: clave.value, url: url?.value });
      };
      const marca = p.listo ? (p.final ? `····${p.final}` : 'listo') : 'sin clave';
      const caja = el('details', { className: 'proveedor', open: abiertos.has(p.id) },
        el('summary', {}, el('b', { textContent: p.nombre }), ' ', el('span', { className: 'chapa', textContent: marca })),
        formulario);
      caja.dataset.id = p.id;
      caja.ontoggle = () => caja.open && pedirLista(p.id);
      return caja;
    }));
    // Las listas de modelos viven fuera, para que repintar no las vacíe.
    for (const p of ia.proveedores) {
      if (!$(`#lista-${p.id}`)) $('#ia').append(el('datalist', { id: `lista-${p.id}` }));
    }
  }

  /** Quién contesta por cada robot, si no es el de todos. */
  function pintarRobots(ia) {
    $('#ia-robots').replaceChildren(...(ia.bots.length ? ia.bots.map((b) => {
      const suya = ia.ajustes.porBot[b.id];
      const quien = el('select', {}, opcion('', 'Como todos'), opcion('local', 'El de este servidor'), ...opcionesDeFuera());
      quien.value = suya?.proveedor ?? '';
      quien.setAttribute('aria-label', `Quién contesta por ${b.nombre}`);
      const modelo = el('input', { autocomplete: 'off', placeholder: 'Modelo', value: suya?.modelo ?? '', hidden: !proveedor(quien.value) });
      modelo.setAttribute('aria-label', `Modelo para ${b.nombre}`);
      const guardar = () => intentar(async () => {
        const de = proveedor(quien.value);
        if (de && !modelo.value.trim()) return;
        pintarIa(await api(`admin/quien/${b.id}`, { proveedor: quien.value, modelo: modelo.value }), false);
      });
      quien.onchange = () => {
        const de = proveedor(quien.value);
        modelo.hidden = !de;
        if (de) {
          modelo.value = ia.sugeridos[de.id];
          modelo.setAttribute('list', `lista-${de.id}`);
          pedirLista(de.id);
          if (!modelo.value) modelo.focus();
        }
        guardar();
      };
      if (suya?.modelo) modelo.setAttribute('list', `lista-${suya.proveedor}`);
      modelo.onchange = guardar;
      modelo.onfocus = () => pedirLista(quien.value);
      return el('li', {}, el('span', { textContent: b.nombre }), quien, modelo);
    }) : [el('li', { textContent: 'Todavía no hay ningún robot.' })]));
  }

  /** `rellenar` deja el formulario como está guardado; si no, no se toca lo que se esté escribiendo. */
  function pintarIa(ia, rellenar = true) {
    ultima = ia;
    const f = $('#ia-ajustes').elements;
    const elegido = rellenar ? ia.ajustes.modelo : f.modelo.value;
    const de = rellenar ? ia.ajustes.charla.proveedor : f.proveedor.value;
    const nombres = ia.modelos.map((m) => m.nombre);
    pintarProveedores(ia);
    f.modelo.replaceChildren(
      opcion('', 'El de serie'),
      ...ia.modelos.filter((m) => m.nombre !== ia.ojos).map((m) => opcion(m.nombre, `${m.nombre} (${m.gb} GB)`)),
    );
    f.modelo.value = nombres.includes(elegido) ? elegido : '';
    f.proveedor.replaceChildren(opcion('', 'El modelo de este servidor'), ...opcionesDeFuera());
    f.proveedor.value = de;
    if (rellenar) {
      f.externo.value = ia.ajustes.charla.modelo;
      f.temperatura.value = ia.ajustes.temperatura;
      f.temperatura.nextElementSibling.value = ia.ajustes.temperatura;
      f.recuerdos.value = ia.ajustes.recuerdos;
      f.instrucciones.value = ia.ajustes.instrucciones;
      f.reglas.value = ia.ajustes.reglas.join('\n');
    }
    pintarEleccion();
    const estado = (nombre, bien, si, no) => el('li', {}, el('b', { textContent: nombre }), el('span', { textContent: bien ? si : no }));
    const fuera = proveedor(ia.ajustes.charla.proveedor);
    $('#ia-servicios').replaceChildren(
      fuera?.listo ? estado('Charla', true, `contesta ${fuera.nombre}, con ${ia.ajustes.charla.modelo}`)
        : estado('Charla', ia.cerebro.tipo === 'ollama', `funciona, con ${ia.cerebro.modelo}`, 'sin modelo: solo respuestas fijas'),
      estado('Voz', ia.voz.hablar, 'funciona', 'apagada'),
      estado('Oído', ia.voz.escuchar, 'funciona', 'apagado'),
      estado('Caras y objetos', ia.vista.reconocer, 'funciona', 'apagado'),
      estado('Describir fotos', ia.vista.describir, 'funciona', `falta el modelo ${ia.ojos}`),
    );
    pintarModelos(ia);
    pintarRobots(ia);
    pintarDescarga(ia.descarga);
  }

  async function verPrompt() {
    const id = $('#ia-bot').value;
    $('#ia-lee').textContent = id ? (await api(`admin/lee/${id}`)).texto : 'Todavía no hay ningún robot.';
  }

  async function abrirIa() {
    listas.clear();
    pintarIa(await api('admin/ia'));
    const lista = bots();
    const antes = $('#ia-bot').value;
    $('#ia-bot').replaceChildren(...lista.map((b) => el('option', { value: b.id, textContent: b.nombre })));
    if (lista.some((b) => b.id === antes)) $('#ia-bot').value = antes;
    await verPrompt();
  }

  $('#ia-ajustes').elements.temperatura.oninput = (e) => { e.target.nextElementSibling.value = e.target.value; };
  $('#ia-ajustes').elements.proveedor.onchange = () => {
    const f = $('#ia-ajustes').elements;
    f.externo.value = ultima.sugeridos[f.proveedor.value] ?? '';
    pintarEleccion();
  };
  $('#ia-bot').onchange = () => intentar(verPrompt);
  $('#ia-ajustes').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    $('#ia-guardado').textContent = '';
    intentar(async () => {
      const ia = await api('admin/ia', {
        modelo: f.modelo.value, temperatura: Number(f.temperatura.value), recuerdos: Number(f.recuerdos.value),
        instrucciones: f.instrucciones.value, reglas: f.reglas.value,
        charla: { proveedor: f.proveedor.value, modelo: f.externo.value },
      });
      pintarIa(ia);
      $('#ia-guardado').textContent = 'Guardado. Vale desde la próxima respuesta.';
      alCambiarIa(ia.cerebro);
      await verPrompt();
    });
  };
  $('#ia-bajar').onsubmit = (e) => {
    e.preventDefault();
    descargar(e.target.elements.nombre.value);
  };

  // --- Consumo ----------------------------------------------------------------

  let uso = null;
  const nombreBot = (id) => (id ? uso.bots.find((b) => b.id === id)?.nombre ?? id : 'Sin robot (pruebas)');
  const nombrePersona = (correo) => correo ?? 'Sin identificar';

  function tabla(id, primera, grupos) {
    const fila = (tipo, celdas) => el('tr', {}, ...celdas.map((textContent, i) => el(tipo, { textContent, className: i ? 'cifra' : '' })));
    $(id).replaceChildren(
      el('thead', {}, fila('th', [primera, 'Coste', 'Respuestas', 'Tokens de entrada', 'Tokens de salida'])),
      el('tbody', {}, ...(grupos.length
        ? grupos.map(([nombre, c]) => fila('td', [nombre, coste(c), numero(c.respuestas), numero(c.entrada), numero(c.salida)]))
        : [el('tr', {}, el('td', { colSpan: 5, textContent: 'Nada este mes.' }))])),
    );
  }

  /** Los de fuera que se han usado este mes, con sus dos precios para ponerlos o corregirlos. */
  function pintarPrecios() {
    const claves = [...new Set(uso.filas.filter((f) => f.proveedor !== 'local').map((f) => `${f.proveedor}:${f.modelo}`))].sort();
    $('#u-precios').replaceChildren(...claves.map((clave) => {
      const precio = uso.precios[clave];
      const campo = (que, valor) => {
        const i = el('input', { type: 'number', min: 0, step: 'any', value: valor ?? '', name: que });
        i.setAttribute('aria-label', `Precio de ${que} de ${clave}`);
        return el('label', {}, que === 'entrada' ? 'Entrada ' : 'Salida ', i);
      };
      const formulario = el('form', { className: 'fila' },
        el('span', { textContent: clave.replace(':', ': ') }),
        campo('entrada', precio?.entrada), campo('salida', precio?.salida),
        el('button', { type: 'submit', textContent: 'Guardar' }));
      formulario.onsubmit = (e) => {
        e.preventDefault();
        const f = e.target.elements;
        intentar(async () => {
          await api('admin/precio', { clave, entrada: f.entrada.value, salida: f.salida.value });
          await abrirConsumo();
        });
      };
      return el('li', {}, formulario);
    }));
    $('#u-precios-caja').hidden = !claves.length;
  }

  async function abrirConsumo() {
    const pedido = $('#u-mes').value;
    uso = await api(pedido ? `admin/uso/${pedido}` : 'admin/uso');
    const meses = uso.meses.includes(uso.mes) ? uso.meses : [uso.mes, ...uso.meses];
    $('#u-mes').replaceChildren(...meses.map((m) => opcion(m, new Date(`${m}-15`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))));
    $('#u-mes').value = uso.mes;
    const total = sumar(uso.filas);
    $('#u-total').textContent = `${numero(total.respuestas)} respuestas, ${numero(total.entrada + total.salida)} tokens, ${coste(total)}.`;
    tabla('#u-bots', 'Robot', agrupar(uso.filas, (f) => nombreBot(f.bot)));
    tabla('#u-personas', 'Persona', agrupar(uso.filas, (f) => nombrePersona(f.usuario)));
    tabla('#u-modelos', 'Modelo', agrupar(uso.filas, (f) => `${f.proveedor === 'local' ? 'este servidor' : f.proveedor}: ${f.modelo}`));
    pintarPrecios();
  }

  function descargarCsv() {
    const cabecera = ['mes', 'robot', 'persona', 'proveedor', 'modelo', 'respuestas', 'llamadas', 'tokens_entrada', 'tokens_salida', 'coste_usd', 'llamadas_sin_precio'];
    const filas = uso.filas.map((f) => [uso.mes, nombreBot(f.bot), nombrePersona(f.usuario), f.proveedor, f.modelo, f.respuestas, f.llamadas, f.entrada, f.salida, Number(f.coste.toFixed(6)), f.sinPrecio]);
    const texto = [cabecera, ...filas].map((fila) => fila.map(celda).join(';')).join('\r\n');
    // La marca del principio es para que las hojas de cálculo lean bien los acentos.
    const url = URL.createObjectURL(new Blob([`\ufeff${texto}`], { type: 'text/csv;charset=utf-8' }));
    el('a', { href: url, download: `consumo-ia-${uso.mes}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $('#u-mes').onchange = () => intentar(abrirConsumo);
  $('#u-recargar').onclick = () => intentar(abrirConsumo);
  $('#u-csv').onclick = () => uso && descargarCsv();

  // --- Registros --------------------------------------------------------------

  function pintarEntradas() {
    const persona = $('#r-persona').value;
    const bot = $('#r-bot').value;
    const nombres = Object.fromEntries(registros.bots.map((b) => [b.id, b.nombre]));
    const suyas = registros.entradas.filter((e) => (!persona || e.usuario === persona) && (!bot || e.bot === bot));
    $('#r-cuantas').textContent = suyas.length > 200 ? `Las 200 últimas de ${suyas.length}.` : suyas.length === 1 ? '1 entrada.' : `${suyas.length} entradas.`;
    $('#r-entradas').replaceChildren(...suyas.slice(0, 200).map((e) => {
      const [que, dicho, respuesta] = contar(e);
      return el('li', {},
        el('p', { className: 'r-meta' },
          el('span', { textContent: cuando(e.fecha) }),
          el('span', { textContent: e.usuario ?? 'sin identificar' }),
          el('span', { textContent: nombres[e.bot] ?? e.bot })),
        el('p', {}, el('b', { textContent: `${que}: ` }), dicho ?? ''),
        respuesta !== undefined ? el('p', {}, el('b', { textContent: `${nombres[e.bot] ?? 'Robot'}: ` }), respuesta) : null);
    }));
  }

  function elegir(select, todas, opciones) {
    const antes = select.value;
    select.replaceChildren(el('option', { value: '', textContent: todas }), ...opciones.map(([value, textContent]) => el('option', { value, textContent })));
    select.value = opciones.some(([v]) => v === antes) ? antes : '';
  }

  async function abrirRegistros() {
    registros = await api('admin/registros');
    elegir($('#r-persona'), 'Todo el mundo', registros.personas.map((p) => [p.correo, p.correo]));
    elegir($('#r-bot'), 'Todos los robots', registros.bots.map((b) => [b.id, b.nombre]));
    $('#r-personas').replaceChildren(...(registros.personas.length ? registros.personas.map((p) => el('tr', {},
      el('td', {}, boton(p.correo, () => { $('#r-persona').value = p.correo; pintarEntradas(); }, { className: 'suelto' }), p.admin ? el('span', { className: 'chapa', textContent: 'administra' }) : null),
      el('td', { textContent: cuando(p.desde) }),
      el('td', { textContent: cuando(p.ultima) }),
      el('td', { textContent: p.admin ? 'todos' : p.bots.join(', ') || 'ninguno' }),
    )) : [el('tr', {}, el('td', { colSpan: 4, textContent: 'Sin inicio de sesión no hay usuarios.' }))]));
    pintarEntradas();
  }

  $('#r-persona').onchange = pintarEntradas;
  $('#r-bot').onchange = pintarEntradas;
  $('#r-recargar').onclick = () => intentar(abrirRegistros);

  // --- Traer un bot ------------------------------------------------------------

  $('#traer').onsubmit = (e) => {
    e.preventDefault();
    const elegidos = [...$('#traer-archivos').files];
    const nota = $('#traer-nota');
    nota.textContent = '';
    intentar(async () => {
      const archivos = {};
      for (const a of elegidos) archivos[a.name] = await a.text();
      let r = await api('admin/importar', { archivos });
      if (r.repetido) {
        if (!confirm(`Aquí ya está ${r.repetido}. ¿Lo cambio por el que traes? Lo que haya aprendido aquí se pierde.`)) return;
        r = await api('admin/importar', { archivos, reemplazar: true });
      }
      e.target.reset();
      await alImportar(r.id);
      nota.textContent = `${r.nombre} ya está aquí.`;
    });
  };

  return {
    abrir: (sala) => intentar({ ia: abrirIa, consumo: abrirConsumo, registros: abrirRegistros }[sala]),
  };
}
