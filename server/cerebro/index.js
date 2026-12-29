// Elige cerebro y filtra lo que sale: sea cual sea, solo puede usar valores permitidos.
import { EMOCIONES, RASGOS } from '../caracter.js';
import { seLee } from '../frases.js';
import { aprendizajeEvidente, responderBasico } from './basico.js';

export function limpiar(salida, acciones) {
  const texto = String(salida?.texto ?? '').trim().slice(0, 600) || '...';
  const aprendizaje = String(salida?.aprendizaje ?? '').trim().slice(0, 240);
  const esRasgo = (r) => Object.hasOwn(RASGOS, r);
  return {
    texto,
    emocion: EMOCIONES.includes(salida?.emocion) ? salida.emocion : 'tranquilo',
    accion: acciones.includes(salida?.accion) ? salida.accion : 'ninguna',
    rasgo: esRasgo(salida?.rasgo) ? salida.rasgo : 'curiosidad',
    aprendizaje: aprendizaje || undefined,
    rasgoAprendido: esRasgo(salida?.rasgoAprendido) ? salida.rasgoAprendido : undefined,
  };
}

/** De practicar se aprende lo que ha pasado, no lo que el modelo cuente: acertar anima y fallar hace prudente. */
function conPractica(salida, { suceso, texto, bien }) {
  if (suceso !== 'practica') return salida;
  return { ...salida, aprendizaje: texto, rasgoAprendido: bien ? 'curiosidad' : 'timidez' };
}

export function crearCerebro({ ollama } = {}) {
  let calentando = false;
  let siguiente = null;

  return {
    /** Adelanta la lectura de la ficha. De una en una, y solo la más reciente. */
    async calentar(ficha) {
      siguiente = ficha;
      if (calentando) return;
      calentando = true;
      while (siguiente) {
        const actual = siguiente;
        siguiente = null;
        try {
          const modelo = await ollama?.detectar();
          if (modelo) await ollama.calentar(actual, modelo);
        } catch (error) {
          console.warn(`No he podido adelantar la lectura: ${error.message}`);
        }
      }
      calentando = false;
    },

    async estado() {
      const modelo = await ollama?.detectar();
      return modelo ? { tipo: 'ollama', modelo } : { tipo: 'basico' };
    },

    /** Lo que el modelo entiende que le piden cambiar, o null si no hay modelo o no contesta. */
    async interpretar(peticion, senal) {
      const modelo = await ollama?.detectar();
      if (!modelo) return null;
      try {
        return await ollama.interpretar(peticion, modelo, senal);
      } catch (error) {
        if (!senal?.aborted) console.warn(`No he podido interpretarlo: ${error.message}`);
        return null;
      }
    },

    async responder(contexto) {
      let aviso;
      const modelo = await ollama?.detectar();
      if (modelo) {
        try {
          const salida = limpiar(await ollama.responder(contexto, modelo), contexto.acciones);
          // A veces solo suelta «...». Si no es porque le han cortado, que lo diga con palabras.
          if (!contexto.senal?.aborted && !seLee(salida.texto)) salida.texto = 'No sé qué decir.';
          if (contexto.entrada.tipo === 'charla') {
            salida.aprendizaje ??= aprendizajeEvidente(contexto.entrada.texto);
          }
          return { ...conPractica(salida, contexto.entrada), cerebro: modelo };
        } catch (error) {
          console.warn(`Fallo del modelo ${modelo}: ${error.message}`);
          aviso = `El modelo ${modelo} no ha contestado; respondo con el cerebro básico.`;
        }
      }
      return { ...conPractica(limpiar(responderBasico(contexto), contexto.acciones), contexto.entrada), cerebro: 'basico', aviso };
    },
  };
}
