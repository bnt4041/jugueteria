// Elige cerebro y filtra lo que sale: sea cual sea, solo puede usar valores permitidos.
import { EMOCIONES, RASGOS } from '../caracter.js';
import { responderBasico } from './basico.js';

export function limpiar(salida, acciones) {
  const texto = String(salida?.texto ?? '').trim().slice(0, 400) || '...';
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

export function crearCerebro({ ollama } = {}) {
  return {
    async estado() {
      const modelo = await ollama?.detectar();
      return modelo ? { tipo: 'ollama', modelo } : { tipo: 'basico' };
    },

    async responder(contexto) {
      let aviso;
      const modelo = await ollama?.detectar();
      if (modelo) {
        try {
          return { ...limpiar(await ollama.responder(contexto, modelo), contexto.acciones), cerebro: modelo };
        } catch (error) {
          console.warn(`Fallo del modelo ${modelo}: ${error.message}`);
          aviso = `El modelo ${modelo} no ha contestado; respondo con el cerebro básico.`;
        }
      }
      return { ...limpiar(responderBasico(contexto), contexto.acciones), cerebro: 'basico', aviso };
    },
  };
}
