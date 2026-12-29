// Lo que no es una frase conocida: el modelo interpreta si le están pidiendo un cambio,
// pero solo puede elegir de esta lista y nada se aplica sin que la persona diga que sí.
import { plano } from './cuerpo.js';

const rasgo = (nombre, signo) => ({ tipo: 'rasgo', rasgo: nombre, signo });

export const CAMBIOS = {
  mas_breve: ['pide respuestas más cortas, que no se enrolle o que abrevie', { tipo: 'largo', breve: true }, '¿Quieres que conteste más corto?'],
  mas_detalle: ['pide respuestas más largas o con más detalle', { tipo: 'largo', breve: false }, '¿Quieres que me explique más?'],
  voz_lenta: ['se queja de que habla rápido o agudo', { tipo: 'tono', signo: -1 }, '¿Quieres que hable más grave y despacio?'],
  voz_viva: ['se queja de que habla lento o grave', { tipo: 'tono', signo: 1 }, '¿Quieres que hable más agudo y rápido?'],
  otra_voz: ['no le gusta cómo suena y quiere otra voz', { tipo: 'otraVoz' }, '¿Quieres que cambie de voz?'],
  mas_gracioso: ['quiere que tenga más humor', rasgo('humor', 1), '¿Quieres que sea más gracioso?'],
  mas_serio: ['quiere que bromee menos', rasgo('humor', -1), '¿Quieres que sea más serio?'],
  mas_timido: ['quiere que sea más prudente o reservado', rasgo('timidez', 1), '¿Quieres que sea más tímido?'],
  menos_timido: ['quiere que tenga menos vergüenza', rasgo('timidez', -1), '¿Quieres que sea menos tímido?'],
  mas_curioso: ['quiere que se interese y pregunte más', rasgo('curiosidad', 1), '¿Quieres que sea más curioso?'],
  menos_curioso: ['quiere que pregunte menos', rasgo('curiosidad', -1), '¿Quieres que pregunte menos?'],
  mas_carinoso: ['quiere que sea más afectuoso', rasgo('carino', 1), '¿Quieres que sea más cariñoso?'],
  menos_carinoso: ['quiere que sea menos empalagoso', rasgo('carino', -1), '¿Quieres que sea menos cariñoso?'],
  regla: ['le manda hacer o no hacer algo de ahora en adelante', null, null],
  premio: ['elogia la respuesta que el robot acaba de dar', { tipo: 'valorar', signo: 1 }, '¿Lo apunto como premio?'],
  queja: ['dice que la respuesta que el robot acaba de dar está mal', { tipo: 'valorar', signo: -1 }, '¿Lo apunto como una respuesta mala?'],
  deshacer: ['quiere que vuelva a como estaba antes', { tipo: 'deshacer' }, '¿Quito el último cambio?'],
  ninguno: ['charla, preguntas, órdenes de moverse o cualquier otra cosa', null, null],
};

const SISTEMA = `Clasificas lo que una persona le dice a su robot mascota: si le está pidiendo que cambie su forma de hablar o de ser, o si opina sobre lo último que ha contestado.
Casi todo es «ninguno»: saludos, preguntas, contar cómo está la persona o cosas suyas, de otros o de una película, pedir un chiste o un dato, mandarle moverse. Ante la duda, «ninguno».
Si le dice cómo tratarle o qué hacer en una ocasión («cuando…», «no me…»), es «regla».

Opciones:
${Object.entries(CAMBIOS).map(([id, [que]]) => `- ${id}: ${que}`).join('\n')}

Responde en JSON con «cambio».`;

const EJEMPLOS = [
  ['qué tal has dormido', 'ninguno'],
  ['no hace falta que me cuentes tanto', 'mas_breve'],
  ['mi padre se enrolla muchísimo', 'ninguno'],
  ['dime cómo se hace una tortilla', 'ninguno'],
  ['frena un poco, que hablas muy deprisa', 'voz_lenta'],
  ['acércate a la ventana', 'ninguno'],
  ['no uses palabrotas nunca', 'regla'],
  ['qué calor hace hoy', 'ninguno'],
  ['eso no tiene ningún sentido', 'queja'],
  ['ayer vi una serie muy graciosa', 'ninguno'],
  ['a ver si te sueltas un poco, que te da corte todo', 'menos_timido'],
  ['vaya chapa me estás soltando', 'mas_breve'],
  ['el partido se me ha hecho eterno', 'ninguno'],
  ['no me trates de usted', 'regla'],
  ['hoy estoy muy cansada', 'ninguno'],
  ['cuando me despida dime hasta mañana', 'regla'],
  ['me ha encantado cómo lo has contado', 'premio'],
];

/** La conversación con la que se le pregunta: los ejemplos de fábrica y lo que ha ido confirmando la persona. */
export function mensajes(dicho, anterior = '', vistos = []) {
  const par = ([frase, cambio], previo = '') => [
    { role: 'user', content: `${previo ? `El robot dijo: «${previo.slice(0, 160)}»\n` : ''}La persona dice: «${frase}»` },
    { role: 'assistant', content: JSON.stringify({ cambio }) },
  ];
  // Lo que dijo que no, la próxima vez es «ninguno»: así se va corrigiendo.
  // Se recorta de ocho en ocho: correr uno cada vez obligaría al modelo a releerlos todos.
  const desde = Math.max(0, Math.floor((vistos.length - 8) / 8) * 8);
  const aprendidos = vistos.slice(desde).map((v) => [v.frase, v.ok ? v.cambio : 'ninguno']);
  return [
    { role: 'system', content: SISTEMA },
    ...[...EJEMPLOS, ...aprendidos].flatMap((e) => par(e)),
    ...par([dicho, 'ninguno'], anterior).slice(0, 1),
  ];
}

export const ESQUEMA = {
  type: 'object',
  properties: { cambio: { type: 'string', enum: Object.keys(CAMBIOS) } },
  required: ['cambio'],
};

/** Para premiar o corregir, la frase tiene que hablar de la respuesta: si no, «me duele la cabeza» le sabe a queja. */
const DE_LA_RESPUESTA = /\b(eso|esa|esta|asi|respuesta|dicho|dices|contest\w*|respond\w*|has|pregunt\w*)\b/;

/** De lo que dice el modelo a una propuesta, o null si no hay nada que proponer. */
export function propuesta(salida, dicho) {
  if (!Object.hasOwn(CAMBIOS, salida?.cambio) || salida.cambio === 'ninguno') return null;
  if (salida.cambio === 'regla') {
    // Con sus palabras: redactándola él, el modelo la tergiversa.
    const suyas = dicho.trim().replace(/[.!\s]+$/, '').slice(0, 160);
    return suyas.length < 4 ? null : { cambio: 'regla', ajuste: { tipo: 'regla', texto: `Te pidieron: «${suyas}»` }, pregunta: `¿Me apunto como regla «${suyas}»?` };
  }
  const [, ajuste, pregunta] = CAMBIOS[salida.cambio];
  if (ajuste.tipo === 'valorar' && !DE_LA_RESPUESTA.test(plano(dicho))) return null;
  return { cambio: salida.cambio, ajuste, pregunta };
}

const SI = /^(?:si|claro|vale|venga|ok|okay|exacto|eso es|hazlo|adelante|por favor|porfa|correcto)(?: (?:si|claro|vale|por favor|porfa|hazlo|gracias|eso))*$/;
const NO = /^(?:no|que va|para nada|dejalo|da igual|asi esta bien)(?: (?:no|gracias|hace falta|dejalo|asi esta bien|da igual))*$/;

/** «si», «no» o null si contesta a otra cosa. Aquí no interpreta ningún modelo. */
export function confirma(dicho, nombre = '') {
  const suyo = plano(nombre);
  const t = (plano(dicho).match(/[a-z0-9]+/g) ?? []).filter((p) => p !== suyo).join(' ');
  return SI.test(t) ? 'si' : NO.test(t) ? 'no' : null;
}
