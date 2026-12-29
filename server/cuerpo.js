// El cuerpo decide qué puede percibir y hacer un bot. El cerebro solo ve esto,
// así que da igual que detrás haya un dibujo o una placa de verdad.

import { ESCENARIOS } from '../web/simulador.js';

export const COMPONENTES = {
  ruedas: 'Ruedas',
  camara: 'Cámara',
  microfono: 'Micrófono',
  altavoz: 'Altavoz',
  tacto: 'Sensor de tacto',
  internet: 'Internet',
};

/** Internet se concede a propósito; las demás piezas vienen puestas. */
export const DE_SERIE = (pieza) => pieza !== 'internet';

export const SUCESOS = {
  puerta: 'Suena la puerta',
  visita: 'Se acerca alguien',
  caricia: 'Le acarician',
  lluvia: 'Empieza a llover',
  bateria: 'Queda poca batería',
};

/** Cómo le ha ido practicando en el Aula, contado con palabras. */
export function contarPractica(d) {
  const donde = `Practicando en «${ESCENARIOS[d.escenario].nombre}»`;
  const n = Number.isInteger(d.choques) && d.choques > 0 ? Math.min(d.choques, 99) : 0;
  const choques = n === 1 ? 'un choque' : `${n} choques`;
  if (d.volcado === true) return `${donde} has volcado.`;
  if (d.llego !== true) return `${donde} no has conseguido llegar a la meta${n ? ` y has tenido ${choques}` : ''}.`;
  return `${donde} has llegado a la meta ${n ? `con ${choques}` : 'sin chocar'}.`;
}

export function accionesPosibles(cuerpo) {
  return cuerpo.ruedas ? ['ninguna', 'ir_puerta', 'ir_ventana', 'ir_base', 'pasear'] : ['ninguna'];
}

export const plano = (texto) => texto.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
const ORDEN = /\b(ve|vete|ven|anda|muevete|pasea|vuelve|acercate|sal|ponte)\b/;

/** Charlando solo se mueve si se lo piden: los modelos pequeños eligen acciones al azar. */
export function pideMoverse(texto) {
  return ORDEN.test(plano(texto));
}

const PASEAR = /\b(recorre(lo)?|explora|(muevete|pasea) por|date una vuelta)\b/;

/**
 * La acción que se le pide, cuando las palabras lo dejan claro. Así no depende de que el
 * modelo acierte a elegirla. `null` si no nombra ningún sitio ni la pelota.
 */
export function loQuePiden(texto) {
  const t = plano(texto);
  if (/\b(pelota|balon)\b/.test(t)) {
    if (/\b(juega|jugamos|a jugar|quieres jugar|empuja|chuta|golpea|dale)\b/.test(t)) return 'jugar_pelota';
    if (ORDEN.test(t) || /\b(busca|coge)\b/.test(t)) return 'ir_pelota';
  }
  if (PASEAR.test(t)) return 'pasear';
  if (!ORDEN.test(t)) return null;
  const sitio = t.match(/\b(puerta|ventana|base)\b/)?.[1];
  if (sitio) return `ir_${sitio}`;
  return /\bpasea\b/.test(t) ? 'pasear' : null;
}

/** Qué llega al cerebro cuando pasa algo. `percibe: false` = no se entera. */
export function percibir(cuerpo, suceso) {
  const si = (texto) => ({ percibe: true, texto });
  const no = (motivo) => ({ percibe: false, texto: motivo });

  switch (suceso) {
    case 'puerta':
      return cuerpo.microfono ? si('Oyes que suena la puerta.') : no('No tiene micrófono.');
    case 'visita':
      if (cuerpo.camara) return si('Ves que alguien se acerca a ti.');
      if (cuerpo.microfono) return si('Oyes pasos cerca, pero no puedes ver quién es.');
      return no('No tiene cámara ni micrófono.');
    case 'caricia':
      return cuerpo.tacto ? si('Notas que te acarician.') : no('No tiene sensor de tacto.');
    case 'lluvia':
      if (cuerpo.camara) return si('Ves por la ventana que empieza a llover.');
      if (cuerpo.microfono) return si('Oyes un repiqueteo en la ventana.');
      return no('No tiene cámara ni micrófono.');
    case 'bateria':
      return si('Notas que te queda poca batería.');
    default:
      throw new Error('Suceso desconocido');
  }
}
