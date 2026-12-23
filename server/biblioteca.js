// Encuentra en los documentos de un bot los fragmentos que tienen que ver con lo que se habla.
// Búsqueda por palabras: sin modelos ni dependencias.

const VACIAS = new Set(('que como para pero porque cuando donde esto esta este estos estas sobre con sin los las del una uno unos unas ' +
  'por son ser fue era muy mas menos tambien hola gracias quien cual cuales tengo tiene tienes sabes puedes cuentame dime habla ' +
  'algo nada todo toda hay sus mis tus ese esa eso nos les busca buscame internet wikipedia').split(' '));

export function palabras(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 2 && !VACIAS.has(p))
    // Plurales: «dinosaurios» y «dinosaurio», «volcanes» y «volcán».
    .map((p) => (p.length > 4 ? p.replace(/(?<=[lnrdz])es$|s$/, '') : p));
}

export function trocear(texto, max = 700) {
  const frases = texto
    .split(/\n\s*\n|(?<=[.!?])\s+/)
    .map((f) => f.trim())
    .filter(Boolean)
    .flatMap((f) => f.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')));
  const trozos = [];
  for (const frase of frases) {
    if (trozos.length && trozos.at(-1).length + frase.length < max) trozos[trozos.length - 1] += ` ${frase}`;
    else trozos.push(frase);
  }
  return trozos;
}

export function buscar(documentos, consulta, cuantos = 3) {
  const terminos = [...new Set(palabras(consulta))];
  if (!terminos.length) return [];
  const trozos = documentos.flatMap((d) =>
    trocear(d.texto).map((texto) => ({ titulo: d.titulo, texto, bolsa: palabras(`${d.titulo} ${texto}`) })),
  );
  const peso = new Map(terminos.map((t) => {
    const con = trozos.filter((x) => x.bolsa.includes(t)).length;
    return [t, Math.log(1 + trozos.length / (con || 1))];
  }));
  return trozos
    .map((x) => {
      let puntos = 0;
      for (const t of terminos) {
        const veces = x.bolsa.filter((p) => p === t).length;
        puntos += peso.get(t) * (veces / (veces + 1));
      }
      return { titulo: x.titulo, texto: x.texto, puntos };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, cuantos)
    .map(({ titulo, texto }) => ({ titulo, texto }));
}
