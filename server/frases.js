// Corta en frases un texto que llega poco a poco, para decir cada una sin esperar al resto.
const FIN = /[.!?…]+["»”)]?(?=\s)/g;

/** Si hay algo que decir en voz alta: al menos una letra o un número. */
export const seLee = (texto) => /[\p{L}\p{N}]/u.test(texto);

export function porFrases(emitir, maximo = 600) {
  let dado = ''; // lo que ya se ha emitido

  function avanzar(entero, completo = false) {
    const texto = entero.trimStart().slice(0, maximo);
    if (!texto) return;
    // Si no continúa lo anterior (ha entrado el cerebro básico), se empieza de nuevo.
    if (!texto.startsWith(dado)) dado = '';
    FIN.lastIndex = dado.length;
    while (FIN.exec(texto)) {
      const frase = texto.slice(dado.length, FIN.lastIndex).trim();
      dado = texto.slice(0, FIN.lastIndex);
      if (frase) emitir(frase);
    }
    if (completo) {
      const resto = texto.slice(dado.length).trim();
      dado = texto;
      if (resto) emitir(resto);
    }
  }

  return { avanzar, terminar: (entero) => avanzar(entero, true) };
}
