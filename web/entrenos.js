// Las sesiones de entreno: marcar cada respuesta, repasar lo hecho y revisar las recetas.
const $ = (s) => document.querySelector(s);

/** Los movimientos que puede llevar una corrección o una receta. */
const ACCIONES = {
  ir_puerta: 'Ir a la puerta', ir_ventana: 'Ir a la ventana', ir_base: 'Ir a su base', ir_pelota: 'Ir a la pelota',
  jugar_pelota: 'Jugar con la pelota', traer_pelota: 'Traer la pelota', pasear: 'Pasear', bailar: 'Bailar', girar: 'Dar media vuelta',
  mirar_arriba: 'Mirar arriba', mirar_abajo: 'Mirar abajo', mirar_izquierda: 'Mirar a la izquierda', mirar_derecha: 'Mirar a la derecha',
  mirar_frente: 'Mirar al frente', mirar_lados: 'Mirar a los lados', asentir: 'Decir que sí con la cabeza', negar: 'Decir que no con la cabeza',
  ninguna: 'No moverse',
};

const cuando = (fecha) => new Date(fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });

/** «6 turnos · 4 bien · 1 mal · 1 sin marcar». */
export function resumen(sesion) {
  const n = (nota) => sesion.turnos.filter((t) => t.nota === nota).length;
  const partes = [`${sesion.turnos.length} ${sesion.turnos.length === 1 ? 'turno' : 'turnos'}`];
  for (const [nota, nombre] of [['bien', 'bien'], ['mal', 'mal'], ['ruido', 'ruido'], [null, 'sin marcar']]) if (n(nota)) partes.push(`${n(nota)} ${nombre}`);
  return partes.join(' · ');
}

const elegir = (el, opciones, valor, nombre) => {
  const select = el('select', { ariaLabel: nombre }, ...Object.entries(opciones).map(([value, textContent]) => el('option', { value, textContent })));
  if (valor) select.value = valor;
  return select;
};

const debia = (d) => (d.tipo === 'accion' ? `debía: ${ACCIONES[d.accion].toLowerCase()}`
  : d.tipo === 'respuesta' ? `debía contestar «${d.texto}»` : `aún no sabe hacerlo${d.texto ? `: ${d.texto}` : ''}`);

/** Los botones de un turno. `guardar(cambio)` manda la nota al servidor. */
export function marcas({ el, boton }, turno, guardar) {
  const nota = (valor, extra) => guardar({ turno: turno.id, nota: valor, ...extra });
  const caja = el('div', { className: 'valorar marcas' });
  if (!turno.nota) {
    caja.append(boton('Bien', () => nota('bien')), boton('Mal', () => nota('mal')), boton('Era ruido', () => nota('ruido')));
    return caja;
  }
  const dicho = turno.nota === 'bien' ? 'Bien' : turno.nota === 'ruido' ? 'Ruido: no cuenta' : turno.debia ? `Mal, ${debia(turno.debia)}` : 'Mal';
  caja.append(el('small', { className: `chapa ${turno.nota}`, textContent: dicho }), boton('Cambiar', () => nota(null)));
  if (turno.nota !== 'mal' || turno.debia) return caja;

  const tipo = elegir(el, { respuesta: 'Contestar otra cosa', accion: 'Hacer un movimiento', nosabe: 'Aún no sabe hacerlo' }, 'respuesta', 'Qué debería haber hecho');
  const texto = el('input', { maxLength: 240, placeholder: '¿Qué debería haber contestado?', ariaLabel: 'Detalle' });
  const accion = elegir(el, ACCIONES, 'ir_pelota', 'Movimiento');
  accion.hidden = true;
  tipo.onchange = () => {
    accion.hidden = tipo.value !== 'accion';
    texto.hidden = tipo.value === 'accion';
    texto.placeholder = tipo.value === 'nosabe' ? '¿Qué le pedías? (opcional)' : '¿Qué debería haber contestado?';
  };
  const form = el('form', { className: 'fila' }, tipo, texto, accion, el('button', { textContent: 'Guardar' }));
  form.onsubmit = (e) => {
    e.preventDefault();
    nota('mal', { debia: { tipo: tipo.value, texto: texto.value, accion: accion.value } });
  };
  caja.append(form);
  return caja;
}

export function crearEntrenos({ api, el, boton, mostrarError, bot, esAdmin, alCambiar }) {
  const abiertas = new Set(); // las sesiones desplegadas, para que sigan así al repintar
  let cargado = null;

  async function intentar(fn) {
    mostrarError('');
    try {
      await fn();
    } catch (error) {
      mostrarError(error.message);
    }
  }

  /** Dos toques: el primero pregunta. */
  function borrar(texto, fn) {
    const b = boton(texto, () => {
      if (b.dataset.seguro) return fn();
      b.dataset.seguro = '1';
      b.textContent = '¿Seguro? Borrar';
    }, { className: 'suelto' });
    return b;
  }

  function pintarSesiones(sesiones) {
    const suyo = bot();
    $('#en-titulo').textContent = `Sesiones de ${suyo.nombre}`;
    const enviar = (cambio) => intentar(async () => {
      alCambiar(await api(`bots/${suyo.id}/marcar`, cambio));
      await abrir();
    });
    $('#en-sesiones').replaceChildren(...(sesiones.length ? sesiones.map((s) => {
      const turnos = el('ol', { className: 'turnos' }, ...s.turnos.map((t) => el('li', {},
        el('p', { className: 'dicho', textContent: t.dicho }),
        el('p', { textContent: t.respondido }),
        t.accion !== 'ninguna' ? el('small', { className: 'nota', textContent: `Hizo: ${(ACCIONES[t.accion] ?? t.accion).toLowerCase()}` }) : null,
        marcas({ el, boton }, t, (cambio) => enviar({ sesion: s.id, ...cambio })))));
      const detalle = el('details', { open: abiertas.has(s.id) },
        el('summary', {}, el('b', { textContent: s.objetivo }), el('small', { className: 'nota', textContent: `${s.fin ? cuando(s.inicio) : 'Abierta'} · ${resumen(s)}` })),
        turnos,
        s.fin ? borrar('Borrar sesión', () => intentar(async () => {
          alCambiar(await api(`bots/${suyo.id}/sesion`, { borrar: s.id }));
          await abrir();
        })) : null);
      detalle.ontoggle = () => (detalle.open ? abiertas.add(s.id) : abiertas.delete(s.id));
      return el('li', {}, detalle);
    }) : [el('li', { className: 'nota', textContent: 'Ninguna todavía. Empieza una en el Aula, encima de la charla.' })]));
  }

  function pintarRecetas({ recetas, bots }) {
    const cambiar = (r, cambio) => intentar(async () => pintarRecetas(await api(`admin/recetas/${r.id}`, cambio)));
    const origen = (r) => el('small', { className: 'nota', textContent: `De ${bots.find((b) => b.id === r.de.bot)?.nombre ?? 'un bot borrado'}, sesión «${r.de.objetivo}»` });
    const vacio = (texto) => [el('li', { className: 'nota', textContent: texto })];

    const borradores = recetas.filter((r) => r.estado === 'borrador' && r.tipo !== 'pendiente').map((r) => {
      const frases = el('textarea', { rows: Math.max(2, r.frases.length), value: r.frases.join('\n') });
      const respuesta = el('textarea', { rows: 2, value: r.respuesta ?? '', maxLength: 300 });
      const accion = r.tipo === 'orden' ? elegir(el, ACCIONES, r.accion, 'Movimiento') : null;
      const datos = () => ({ frases: frases.value.split('\n'), respuesta: respuesta.value, ...(accion && { accion: accion.value }) });
      return el('li', {},
        el('b', { textContent: r.tipo === 'orden' ? 'Orden' : 'Respuesta' }), origen(r),
        el('label', {}, 'Cuando le digan (una frase por línea)', frases),
        accion ? el('label', {}, 'Hace', accion) : null,
        el('label', {}, r.tipo === 'orden' ? 'Y contesta (opcional)' : 'Contesta', respuesta),
        el('div', { className: 'fila' },
          boton('Compartir', () => cambiar(r, { ...datos(), estado: 'aprobada' }), { className: 'principal' }),
          boton('Descartar', () => cambiar(r, { estado: 'descartada' }))));
    });
    $('#en-borradores').replaceChildren(...(borradores.length ? borradores : vacio('Nada por revisar. Salen al terminar una sesión.')));

    const compartidas = recetas.filter((r) => r.estado === 'aprobada').map((r) => el('li', {},
      el('span', { textContent: `«${r.frases.join('», «')}» → ${r.tipo === 'orden' ? ACCIONES[r.accion] : `«${r.respuesta}»`}` }),
      boton('Retirar', () => cambiar(r, { estado: 'borrador' }))));
    $('#en-compartidas').replaceChildren(...(compartidas.length ? compartidas : vacio('Todavía no hay ninguna.')));

    const pendientes = recetas.filter((r) => r.estado === 'borrador' && r.tipo === 'pendiente').map((r) => el('li', {},
      el('span', { textContent: `«${r.frases[0]}»${r.respuesta ? ` · ${r.respuesta}` : ''}` }),
      boton('Quitar', () => cambiar(r, { estado: 'descartada' }))));
    $('#en-pendientes').replaceChildren(...(pendientes.length ? pendientes : vacio('Nada pendiente.')));
  }

  async function abrir() {
    const suyo = bot();
    if (!suyo) return;
    cargado = suyo.id;
    for (const tarjeta of document.querySelectorAll('#entrenos .de-admin')) tarjeta.hidden = !esAdmin();
    await intentar(async () => {
      pintarSesiones((await api(`bots/${suyo.id}/sesiones`)).sesiones);
      if (esAdmin()) pintarRecetas(await api('admin/recetas'));
    });
  }

  return {
    abrir,
    /** Al cambiar de robot con la pantalla abierta. */
    alDia: () => { if (bot() && bot().id !== cargado) abrir(); },
    /** Al salir: la próxima vez se vuelve a leer. */
    soltar: () => { cargado = null; },
  };
}
