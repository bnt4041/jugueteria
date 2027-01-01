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

/** Pedirle que le acerque algo: como no tiene brazos, la pelota se la empuja. */
const TRAER = /\b(traeme|traenos|traela|trae|traes|traer(me|la|nos)?|llevame|llevale|llevanos|acercame|acercale|pasame|pasala|pasale|pasas|pasarme|tirame|tirala|tirale|tiras|tirar(me|la)?|lanzame|devuelveme)\b/;

const PASEAR = /\b(recorre(lo)?|explora|(muevete|pasea) por|date una vuelta)\b/;

/**
 * La acción que se le pide, cuando las palabras lo dejan claro. Así no depende de que el
 * modelo acierte a elegirla. `null` si no nombra ningún sitio ni la pelota.
 */
export function loQuePiden(texto) {
  const t = plano(texto);
  if (/\b(pelota|balon)\b/.test(t)) {
    if (/\bno (me |te |la |le )?(juegues|traigas|tires|pases|empujes|chutes|toques|quiero jugar)\b|\b(me|te) gusta\b/.test(t)) return null;
    if (TRAER.test(t)) return 'traer_pelota';
    // «Juega conmigo» es pasársela, no darle golpes él solo.
    if (/\bconmigo\b/.test(t) && /\b(juega|juegas|jugar|jugamos|juguemos)\b/.test(t)) return 'traer_pelota';
    if (/\b(juega|juegas|jugar|jugamos|juguemos|empuja|chuta|golpea|dale)\b/.test(t)) return 'jugar_pelota';
    if (ORDEN.test(t) || /\b(busca|coge)\b/.test(t)) return 'ir_pelota';
  }
  if (PASEAR.test(t)) return 'pasear';
  if (!ORDEN.test(t)) return null;
  const sitio = t.match(/\b(puerta|ventana|base)\b/)?.[1];
  if (sitio) return `ir_${sitio}`;
  return /\bpasea\b/.test(t) ? 'pasear' : null;
}

/** Si pregunta la fecha ('dia') o la hora ('hora'). «¿Qué día es tu cumpleaños?» no. */
export function pideFecha(texto) {
  const t = plano(texto);
  if (/\bque horas? (es|son)\b|\b(dime|sabes) la hora\b/.test(t)) return 'hora';
  if (/\bque (dia|fecha) es hoy\b|\ba que (dia|fecha) estamos\b|\ben que (dia|mes|ano) estamos\b|\bfecha de hoy\b|\bque (dia|fecha) es\W*$/.test(t)) return 'dia';
  return null;
}

/** La fecha o la hora donde está quien pregunta: la zona la dice su navegador. */
export function decirFecha(que, zona, ahora = new Date()) {
  const formato = (opciones) => {
    try {
      return new Intl.DateTimeFormat('es-ES', { ...opciones, timeZone: zona || 'Europe/Madrid' }).format(ahora);
    } catch {
      return new Intl.DateTimeFormat('es-ES', { ...opciones, timeZone: 'Europe/Madrid' }).format(ahora);
    }
  };
  if (que === 'dia') return `Hoy es ${formato({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`;
  const hora = formato({ hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
  return `${/^0?1:/.test(hora) ? 'Es la' : 'Son las'} ${hora}.`;
}

export const pideBateria = (texto) =>
  /\b(andas|vas|estas|tienes|queda|nivel|cuanta)\b.{0,15}\b(bateria|carga|energia|pilas?)\b|\bestas cargad[oa]\b/.test(plano(texto));

const COGER = /\b(traeme|traenos|trae|dame|pasame|coge|cogeme|agarra|tirame|llevame|llevale)\b.{0,12}\b(cubo|caja|cono|cilindro|bote|lata|maceta|planta|silla|juguete|libro|mando|zapato|vaso|agua)s?\b/;

/**
 * Le mandan algo que no puede o no sabe hacer. Se contesta aquí porque el modelo
 * responde «¡enseguida!» y luego no se mueve. `null` si no es el caso.
 */
export function pideLoQueNoSabe(texto) {
  const t = plano(texto);
  if (/\bno\b/.test(t)) return null;
  if (COGER.test(t)) return { texto: 'No tengo brazos para coger eso. Puedo empujar la pelota o ir hasta donde me digas.' };
  if (/\bsalta\b/.test(t)) return { texto: 'No puedo saltar: no tengo piernas.' };
  if (/\b(escondete|sigueme|siguelo|siguela|persigueme|persigue)\b(?!\s+\w+ndo\b)/.test(t)) return { texto: 'Eso todavía no sé hacerlo. ¿Me enseñas?', porAprender: true };
  return null;
}

/** Si pide música («alegre» o «tranquila») o que la quite («parar»). */
export function pideMusica(texto) {
  const t = plano(texto);
  if (/\b(quita|apaga|deten|basta de|deja de)\b.{0,12}\b(musica|cancion|cantar)\b|\bpara (la |esa )(musica|cancion)\b|\bpara de cantar\b|\bno\b.{0,15}\b(musica|cantes)\b/.test(t)) return 'parar';
  const pide = /\b(pon|ponme|poned|toca|tocame|reproduce|quiero|escuchar|escuchemos)\b.{0,30}\b(musica|cancion|canciones)\b|\b(canta|cantame)\b|^\W*musica\W*$/.test(t);
  if (!pide) return null;
  return /\b(tranquil|relaj|suave|dormir|calma)/.test(t) ? 'tranquila' : 'alegre';
}

export function pideBailar(texto) {
  const t = plano(texto);
  if (/\b(no|deja de|para de)\b.{0,10}\bbail|\bte gusta\b.{0,10}\bbail/.test(t)) return false;
  return /\b(baila|bailes|bailar|bailando|bailamos|bailemos)\b/.test(t);
}

export const pideGirar = (texto) => /\b(date la vuelta|da la vuelta|media vuelta|gira|girate)\b/.test(plano(texto));

/**
 * Qué hacer con la cabeza, si se lo piden: gira a los lados y sube y baja (lo que
 * permiten los dos servos del cuello). `null` si no va de eso.
 */
export function pideCabeza(texto) {
  const t = plano(texto);
  if (/\bno (me )?mires\b/.test(t)) return null;
  if (/\b(asiente|asentir|di que si con la cabeza|haz que si con la cabeza)\b/.test(t)) return 'asentir';
  if (/\b(niega con la cabeza|di que no con la cabeza|haz que no con la cabeza)\b/.test(t)) return 'negar';
  if (/\b(endereza|centra)\b.{0,12}\bcabeza\b|\bcabeza (recta|al frente|en su sitio)\b|\bmira (al frente|de frente|hacia delante|hacia adelante)\b/.test(t)) return 'mirar_frente';
  const mira = /\b(mira|mires|mirar)\b/.test(t);
  const cabeza = /\b(cabeza|mirada|vista)\b/.test(t);
  if ((mira && /\b(arriba|techo|cielo)\b/.test(t)) || /\b(levanta|sube|alza)\b.{0,12}\b(cabeza|mirada|vista)\b/.test(t)) return 'mirar_arriba';
  if ((mira && /\b(abajo|suelo)\b/.test(t)) || /\b(baja|agacha|inclina)\b.{0,12}\b(cabeza|mirada|vista)\b/.test(t)) return 'mirar_abajo';
  if ((mira || cabeza) && /\bizquierda\b/.test(t)) return 'mirar_izquierda';
  if ((mira || cabeza) && /\bderecha\b/.test(t)) return 'mirar_derecha';
  if (/\b(mueve|gira)\b.{0,10}\bcabeza\b/.test(t) || (mira && /\b(a los lados|a un lado y (a |al )?otro)\b/.test(t))) return 'mirar_lados';
  return null;
}

const CON_LA_CABEZA = {
  mirar_arriba: 'Miro arriba. Mi cabeza sube un poco, hasta 25 grados.',
  mirar_abajo: 'Miro abajo.',
  mirar_izquierda: 'Miro a la izquierda.',
  mirar_derecha: 'Miro a la derecha.',
  mirar_frente: 'Vuelvo a mirar al frente.',
  mirar_lados: 'Miro a un lado y a otro.',
  asentir: '¡Sí, sí!',
  negar: 'No, no.',
};

export const gestoCabeza = (accion) => ({ texto: CON_LA_CABEZA[accion], emocion: 'curioso', accion });

/** Qué contesta y qué hace cuando le piden música o que baile, según las piezas que tenga. */
export function fiesta(cuerpo, baile, musica) {
  const suena = cuerpo.altavoz ? musica ?? 'alegre' : undefined;
  let texto = baile ? '¡Música y a bailar!' : '¡Ahí va una canción de las mías!';
  if (baile && !cuerpo.ruedas) texto = suena ? 'Sin ruedas no puedo bailar, pero pongo música.' : 'Sin ruedas no puedo bailar.';
  else if (!suena) texto = baile ? '¡A bailar! Aunque sin altavoz no hay música.' : 'No tengo altavoz para poner música.';
  return { texto, emocion: 'alegre', accion: baile && cuerpo.ruedas ? 'bailar' : 'ninguna', musica: suena };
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
