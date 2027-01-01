// Música propia, hecha en el navegador con osciladores: no se descarga nada ni se usa la de nadie.

// Notas en semitonos desde el do central; null es un silencio.
const TEMAS = {
  alegre: {
    paso: 0.2, vueltas: 4, onda: 'square',
    melodia: [0, 4, 7, 12, 9, 7, 4, 7, 5, 9, 12, 9, 7, null, 2, null],
    bajo: [-24, null, -17, null, -24, null, -17, null, -19, null, -12, null, -17, null, -22, null],
  },
  tranquila: {
    paso: 0.42, vueltas: 3, onda: 'sine',
    melodia: [7, null, 4, null, 9, 7, 4, null, 5, null, 2, null, 4, 2, 0, null],
    bajo: [-12, null, null, null, -15, null, null, null, -19, null, null, null, -17, null, null, null],
  },
};

export function crearMusica(alCambiar = () => {}) {
  let contexto = null;
  let salida = null; // lo que está sonando
  let fin = 0;

  function parar() {
    if (!salida) return;
    clearTimeout(fin);
    salida.disconnect();
    salida = null;
    alCambiar(false);
  }

  function nota(semitonos, cuando, dura, onda, fuerza) {
    const oscilador = contexto.createOscillator(), volumen = contexto.createGain();
    oscilador.type = onda;
    oscilador.frequency.value = 261.63 * 2 ** (semitonos / 12);
    // Entra y sale suave, para que no chasquee.
    volumen.gain.setValueAtTime(0, cuando);
    volumen.gain.linearRampToValueAtTime(fuerza, cuando + 0.02);
    volumen.gain.exponentialRampToValueAtTime(0.001, cuando + dura);
    oscilador.connect(volumen).connect(salida);
    oscilador.start(cuando);
    oscilador.stop(cuando + dura);
  }

  return {
    tocar(estilo) {
      parar();
      const tema = TEMAS[estilo] ?? TEMAS.alegre;
      contexto ??= new AudioContext();
      contexto.resume();
      salida = contexto.createGain();
      salida.gain.value = 0.5;
      salida.connect(contexto.destination);
      const { paso, vueltas, onda, melodia, bajo } = tema, desde = contexto.currentTime + 0.05;
      for (let i = 0; i < vueltas * melodia.length; i++) {
        const cuando = desde + i * paso;
        const alta = melodia[i % melodia.length], grave = bajo[i % bajo.length];
        if (alta !== null) nota(alta, cuando, paso * 0.95, onda, onda === 'square' ? 0.07 : 0.2);
        if (grave !== null) nota(grave, cuando, paso * 1.8, 'triangle', 0.18);
      }
      fin = setTimeout(parar, (vueltas * melodia.length * paso + 0.3) * 1000);
      alCambiar(true);
    },
    parar,
    sonando: () => Boolean(salida),
  };
}
