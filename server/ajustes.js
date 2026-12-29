// Lo que se le puede ajustar hablando: de una frase a un cambio en su voz, su carácter o sus reglas.
// Por frases conocidas y no por el modelo: un modelo pequeño no debe retocarse solo a su criterio.
import { plano } from './cuerpo.js';

const PIDE = '(?:(?:quiero que|me gustaria que|puedes|podrias|intenta) )?';
const POCO = '(?:(?:un poco|algo|mucho) )?';
const HABLA = '(?:habla|hables|hablar|hablame)';
const SE = '(?:se|seas|ser|ponte|muestrate)';
const ADJETIVOS = { gracios: ['humor', 1], divertid: ['humor', 1], seri: ['humor', -1], timid: ['timidez', 1], curios: ['curiosidad', 1], carinos: ['carino', 1] };
const ADJETIVO = `(${Object.keys(ADJETIVOS).join('|')})[oa]`;

const casa = (patron, t) => t.match(new RegExp(`^(?:${patron})$`));

function rasgo(palabra, sentido) {
  const [nombre, signo] = ADJETIVOS[palabra];
  return { tipo: 'rasgo', rasgo: nombre, signo: signo * sentido };
}

/** Las que se comparan sin tildes ni mayúsculas, como frase entera. */
function frase(t) {
  let m;
  if ((m = casa(`${PIDE}${HABLA} ${POCO}(?:con (?:la )?voz )?(mas|menos) (agud[oa]|grave|rapido|despacio|lento)`, t)
    ?? casa(`${PIDE}(?:pon|ponte) (?:la |una )?voz ${POCO}(mas|menos) (aguda|grave)`, t))) {
    const sube = /agud|rapido/.test(m[2]) ? 1 : -1;
    return { tipo: 'tono', signo: m[1] === 'mas' ? sube : -sube };
  }
  if (casa(`${PIDE}(?:cambia|cambies|cambiar|pon|ponte)(?: de| la| tu)?(?: otra)? voz`, t)) return { tipo: 'otraVoz' };
  if (casa(`${PIDE}(?:${SE} ${POCO}(?:mas )?breve|${HABLA} ${POCO}menos|no te enrolles(?: tanto)?|(?:responde|contesta) ${POCO}mas corto)`, t)) {
    return { tipo: 'largo', breve: true };
  }
  if (casa(`${PIDE}(?:${HABLA} ${POCO}mas|(?:explicate|te expliques|explicarte) ${POCO}(?:mas|mejor))`, t)) return { tipo: 'largo', breve: false };
  if ((m = casa(`${PIDE}${SE} ${POCO}(mas|menos) ${ADJETIVO}`, t))) return rasgo(m[2], m[1] === 'mas' ? 1 : -1);
  if ((m = casa(`no seas tan ${ADJETIVO}`, t))) return rasgo(m[1], -1);
  if (casa('muy bien(?: hecho| dicho| contestado)?|bien hecho|bien dicho|buena respuesta|asi me gusta|eso (?:si )?(?:esta|ha estado) (?:muy )?bien|me (?:ha )?gusta(?:do)?(?: mucho)?', t)) {
    return { tipo: 'valorar', signo: 1 };
  }
  if (casa('no me (?:ha )?gusta(?:do)?(?: eso| nada| como lo has dicho)?|eso (?:no|esta mal|no esta bien)|mal hecho|mala respuesta|asi no', t)) {
    return { tipo: 'valorar', signo: -1 };
  }
  if (casa('deshaz (?:eso|el (?:ultimo )?cambio)|vuelve a como antes', t)) return { tipo: 'deshacer' };
  if (casa('que (?:has cambiado|ajustes has hecho|cambios has hecho)', t)) return { tipo: 'cambios' };
  return null;
}

/** El ajuste que pide lo que le dicen, o `null` si es conversación corriente. */
export function pideAjuste(dicho, nombre = '') {
  // Las que guardan lo dicho tal cual, con sus tildes.
  const limpio = dicho.trim().replace(/^(?:oye|vale|venga)[,\s]+/i, '');
  let m;
  if ((m = limpio.match(/^ll[aá]mame\s+(\p{L}[\p{L} ]{1,30}?)[.!]*$/iu))) return { tipo: 'nombre', nombre: m[1] };
  if ((m = limpio.match(/^(?:a partir de ahora|desde ahora|de ahora en adelante)[,:]?\s+(.{4,160}?)[.!]*$/i))
    ?? (m = limpio.match(/^(no vuelvas a\s+.{3,160}?)[.!]*$/i))) return { tipo: 'regla', texto: m[1] };
  m = limpio.match(/^(?:no[,.]?\s+)?(?:(?:mejor|tienes que)\s+(?:di|responde|contesta|decir|responder)|(?:deber[ií]as|tendr[ií]as que)\s+(?:haber dicho|haber contestado|decir|responder|contestar))[:,]?\s+[«"]?(.{2,100}?)[»"]?[.!]*$/i);
  if (m) return { tipo: 'valorar', signo: -1, correccion: m[1] };

  const suyo = plano(nombre);
  const palabras = (plano(dicho).match(/[a-z0-9]+/g) ?? []).filter((p) => p !== suyo);
  while (['oye', 'vale', 'venga', 'pero', 'anda'].includes(palabras[0])) palabras.shift();
  return frase(palabras.join(' ').replace(/ (?:por favor|porfa)$/, ''));
}

/** Lo que despierta sin pedir nada: reírse con él o decirle cosas bonitas le va cambiando. */
export function reaccion(dicho) {
  const t = plano(dicho);
  if (/\b(?:ja){2,}\b|\b(?:je){2,}\b|que gracioso|que risa|me parto/.test(t)) return 'humor';
  if (/\bte quiero(?: mucho)?\W*$|me encantas|que (?:mono|bonito|majo) eres|eres (?:muy )?(?:mono|bonito|majo|adorable)/.test(t)) return 'carino';
  return null;
}
