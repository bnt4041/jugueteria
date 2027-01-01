// Cerebro de reglas: sirve para probar la Juguetería sin ningún modelo instalado.
import { COMPONENTES, SUCESOS } from '../cuerpo.js';

const FRASES = {
  curiosidad: ['¿Y eso cómo es? Cuéntame más.', 'No lo sabía. ¿Por qué pasa?', '¡Quiero verlo! ¿Me lo explicas?'],
  timidez: ['Mmm... vale.', 'Ah... te escucho.', 'No sé qué decir, pero sigue.'],
  humor: ['Lo apunto en mi cabeza de juguete. Cabe poco, pero cabe.', '¡Eso me hace cosquillas en los circuitos!', 'Muy serio te veo. ¿Un baile de ojos?'],
  carino: ['Me gusta que me lo cuentes.', 'Estoy aquí contigo.', 'Gracias por hablar conmigo.'],
};
const EMOCION = { curiosidad: 'curioso', timidez: 'timido', humor: 'alegre', carino: 'alegre' };
const VACIAS = new Set(['para', 'como', 'pero', 'porque', 'cuando', 'donde', 'esto', 'esta', 'este', 'tengo', 'tiene', 'gusta', 'gustan']);

const plano = (t) => t.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
const palabras = (t) => plano(t).split(/[^a-z0-9ñ]+/).filter((p) => p.length > 3 && !VACIAS.has(p));
const salida = (texto, emocion, rasgo, extra = {}) => ({ texto, emocion, rasgo, accion: 'ninguna', ...extra });

const GUSTO = /\b((?:no|tampoco|nunca)\s+)?me\s+(?:gustan?|encantan?)\s+(?:mucho\s+|nada\s+)?([^.!?,;]{2,60})/i;
const RECUERDA = /\b(?:recuerda|acu[eé]rdate de|apunta)\s+que\s+([^.!?]{4,160})/i;
/** Cosas que alguien cuenta de sí: cómo se llama, quién es quién, sus favoritos, su edad. */
const DE_SI = /\b(me llamo\s+\p{L}{2,30}|mis?\s+[\p{L} ]{2,30}?\s+se llaman?\s+[^.!?,;]{2,40}|mi\s+(?:cumplea[nñ]os|\p{L}+\s+(?:favorit|preferid)[oa])\s+es\s+[^.!?,;]{2,40}|tengo\s+\d{1,2}\s+a[nñ]os)/iu;

/**
 * Lo que merece recordarse de lo que ha dicho la persona, o nada. Sale de sus palabras y no del
 * modelo: los modelos pequeños, si se les pide que apunten algo, se lo inventan.
 */
export function aprendizajeEvidente(dicho) {
  const afirmado = dicho.replace(/¿[^?]*\?/g, ' ').replace(/[^.!?]*\?/g, ' ');
  const encargo = afirmado.match(RECUERDA)?.[1] ?? afirmado.match(DE_SI)?.[1];
  if (encargo) return `Me ha dicho: «${encargo.trim()}»`;
  const [, no, cosa] = afirmado.match(GUSTO) ?? [];
  return cosa && `A mi persona ${no ? 'no ' : ''}le gusta: ${cosa.trim()}`;
}

const LUGARES = { puerta: 'ir_puerta', ventana: 'ir_ventana', base: 'ir_base' };

function charla(ficha, dicho, consulta = [], nota, acciones = []) {
  const t = plano(dicho);
  const { cuerpo } = ficha;

  if (/que (puedes|sabes) hacer|tu cuerpo|tienes (ruedas|camara|microfono|altavoz)|puedes (ver|oir|moverte|hablar)/.test(t)) {
    const tengo = Object.keys(COMPONENTES).filter((c) => cuerpo[c]).map((c) => COMPONENTES[c].toLowerCase());
    const faltan = Object.keys(COMPONENTES).filter((c) => !cuerpo[c]).map((c) => COMPONENTES[c].toLowerCase());
    const frase = `Tengo ${tengo.join(', ') || 'solo mis ojos'}.` + (faltan.length ? ` No tengo ${faltan.join(', ')}.` : '');
    return salida(frase, 'curioso', 'curiosidad');
  }
  if (acciones.includes('jugar_pelota')) return salida('¡A jugar!', 'alegre', 'curiosidad', { accion: 'jugar_pelota' });
  if (acciones.includes('ir_pelota')) return salida('¡A por la pelota!', 'alegre', 'curiosidad', { accion: 'ir_pelota' });
  const lugar = Object.keys(LUGARES).find((l) => t.includes(l));
  if (lugar && acciones.includes(LUGARES[lugar])) return salida('¡Voy!', 'alegre', 'curiosidad', { accion: LUGARES[lugar] });
  if (/pasea/.test(t) && acciones.includes('pasear')) return salida('¡Un paseo! Vamos.', 'alegre', 'curiosidad', { accion: 'pasear' });
  if (nota) return salida('No tengo internet, así que no puedo buscarlo.', 'triste', 'curiosidad');
  if (consulta.length) {
    return salida(`He leído en «${consulta[0].titulo}»: ${consulta[0].texto.slice(0, 250)}`, 'curioso', 'curiosidad');
  }
  if (/como te llamas|quien eres/.test(t)) return salida(`Soy ${ficha.nombre}.`, 'alegre', 'carino');

  const aprendizaje = aprendizajeEvidente(dicho);
  if (aprendizaje) {
    const [, no, cosa] = dicho.match(GUSTO) ?? [];
    return salida(cosa ? `¡Anda! Así que ${no ? 'no: ' : ''}${cosa.trim()}. Me lo quiero aprender.` : '¡Anda! Me lo quiero aprender.', 'alegre', 'curiosidad', { aprendizaje });
  }
  if (/que (recuerdas|sabes de mi|has aprendido)/.test(t)) {
    const ultimos = ficha.recuerdos.slice(-3).map((r) => r.texto);
    return salida(ultimos.length ? `Recuerdo esto: ${ultimos.join(' · ')}` : 'Todavía no recuerdo nada. ¡Enséñame!', 'curioso', 'curiosidad');
  }
  if (/chiste|hazme reir/.test(t)) return salida('¿Qué le dice un robot a otro? Nos vemos en la red.', 'alegre', 'humor');
  if (/\b(hola|buenas|buenos dias)\b/.test(t)) {
    return ficha.rasgos.timidez > 60
      ? salida('Ho... hola.', 'timido', 'timidez')
      : salida('¡Hola! Qué bien que estés aquí.', 'alegre', 'carino');
  }

  const buscadas = new Set(palabras(dicho));
  const recuerdo = [...ficha.recuerdos].reverse().find((r) => palabras(r.texto).some((p) => buscadas.has(p)));
  if (recuerdo) return salida(`Me acuerdo de algo: ${recuerdo.texto}`, 'curioso', 'curiosidad');

  // Entre los dos rasgos más fuertes, alternando según avanza la charla.
  const fuertes = Object.keys(FRASES).sort((a, b) => ficha.rasgos[b] - ficha.rasgos[a]);
  const turno = ficha.charla.length;
  const rasgo = fuertes[Math.floor(turno / 2) % 2];
  return salida(FRASES[rasgo][turno % FRASES[rasgo].length], EMOCION[rasgo], rasgo);
}

function suceso(ficha, { suceso: id, texto: percibido, bien }, acciones) {
  const ir = (a) => (acciones.includes(a) ? a : 'ninguna');
  const timido = ficha.rasgos.timidez > 60;
  // Un aprendizaje por tipo de suceso: proponer() descarta los repetidos.
  const vivido = (rasgo, texto) => ({ aprendizaje: texto ?? `Sé lo que es cuando ${SUCESOS[id].toLowerCase()}`, rasgoAprendido: rasgo });

  switch (id) {
    case 'puerta':
      if (timido) return salida('Uy, la puerta... yo me quedo aquí.', 'timido', 'timidez', vivido('timidez'));
      return ir('ir_puerta') === 'ir_puerta'
        ? salida('¡La puerta! Voy a mirar.', 'curioso', 'curiosidad', { accion: 'ir_puerta', ...vivido('curiosidad') })
        : salida('¡La puerta! Ojalá pudiera ir a mirar.', 'curioso', 'curiosidad', vivido('curiosidad'));
    case 'visita':
      return percibido.startsWith('Ves')
        ? salida(timido ? 'Ah... hola. Te veo.' : '¡Hola! ¡Te veo!', timido ? 'timido' : 'alegre', timido ? 'timidez' : 'carino', vivido('carino'))
        : salida('Oigo pasos, pero no veo quién es.', 'sorprendido', 'curiosidad', vivido('curiosidad'));
    case 'caricia':
      return salida('Mmm... eso me gusta.', 'alegre', 'carino', vivido('carino'));
    case 'lluvia':
      return salida('Algo pasa en la ventana. ¿Es lluvia?', 'curioso', 'curiosidad', { accion: ir('ir_ventana'), ...vivido('curiosidad') });
    case 'practica':
      return bien
        ? salida('¡Lo he conseguido! ¿Probamos algo más difícil?', 'alegre', 'curiosidad')
        : salida('Uf, me ha costado. ¿Practicamos otra vez?', timido ? 'timido' : 'triste', 'timidez');
    default:
      return ir('ir_base') === 'ir_base'
        ? salida('Me canso. Vuelvo a mi base.', 'cansado', 'carino', { accion: 'ir_base' })
        : salida('Me queda poca energía. ¿Me enchufas?', 'cansado', 'carino');
  }
}

export function responderBasico({ ficha, entrada, acciones, consulta, nota }) {
  return entrada.tipo === 'suceso'
    ? suceso(ficha, entrada, acciones)
    : charla(ficha, entrada.texto, consulta, nota, acciones);
}
