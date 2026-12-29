// Cuándo le están hablando, y cuándo lo que oye es su propia voz. Sin navegador: se prueba con node.

const SILENCIO = 1200; // callado este rato, la frase ha terminado
const ESPERA = 12_000; // sin que nadie diga nada, se deja de escuchar
const MAXIMO = 30_000;
const TRAMO = 1500; // mientras el bot habla no se guarda más que esto antes de que le interrumpan

/**
 * Decide, muestra a muestra, qué hacer con lo que entra por el micro. `bot` es 'habla', 'piensa' o
 * null. Devuelve 'sigue', 'interrumpe' (le hablan encima), 'renueva' (tirar lo grabado y empezar
 * otra vez), 'fin' (la frase está entera) o 'nadie'.
 */
export function detector(inicio) {
  let ruido = 0.01;
  let desde = inicio;
  let tramo = inicio;
  let empezo = 0;
  let ultima = 0;
  let antes = null;
  let recientes = [];

  return {
    paso(nivel, ahora, bot = null) {
      const callaAhora = antes && !bot;
      antes = bot;
      if (!bot && ahora - inicio < 300) {
        ruido = Math.max(0.005, Math.min(ruido, nivel));
        return 'sigue';
      }
      // Encima de su voz hace falta hablar más fuerte: algo de eco siempre se cuela.
      const hay = nivel > (bot === 'habla' ? Math.max(0.05, ruido * 5) : Math.max(0.02, ruido * 3));
      if (hay) ultima = ahora;
      if (empezo) return ahora - ultima > SILENCIO || ahora - empezo > MAXIMO ? 'fin' : 'sigue';

      recientes = [...recientes.slice(-4), hay];
      // Para cortarle hay que insistir: un golpe o una tos suelta no bastan.
      if (hay && (!bot || recientes.filter(Boolean).length >= 3)) {
        empezo = ahora;
        return bot ? 'interrumpe' : 'sigue';
      }
      if (bot) desde = ahora;
      else if (ahora - desde > ESPERA) return 'nadie';
      // Lo grabado hasta aquí es, como mucho, la cola de su propia voz.
      if (callaAhora || (bot && !recientes.some(Boolean) && ahora - tramo > TRAMO)) {
        tramo = ahora;
        return 'renueva';
      }
      return 'sigue';
    },
  };
}

const palabras = (frase) => frase.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').match(/[a-z0-9]+/g) ?? [];

/** Lo oído es casi todo lo que él estaba diciendo: se ha oído a sí mismo. */
export function esEco(oido, dicho) {
  const suyas = new Set(palabras(dicho));
  const oidas = palabras(oido);
  return oidas.length >= 3 && oidas.filter((p) => suyas.has(p)).length >= oidas.length * 0.75;
}

/** Solo le piden que se calle: se calla y sigue escuchando, sin contestar. */
export const mandaCallar = (frase) => /^(para|calla|callate|silencio|espera|un momento|basta|vale ya|ya vale)$/.test(palabras(frase).join(' '));
