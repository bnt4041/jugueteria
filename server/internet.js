// La única salida a internet de la Juguetería: el buscador propio, Wikipedia y las páginas que añada una persona.
// El modelo nunca elige direcciones.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { Invalido } from './caracter.js';

const AGENTE = { 'user-agent': 'Jugueteria/0.2 (app local de aficionado)' };
const MAX_PAGINA = 2_000_000;

const PETICION = /(?:\bbusca(?:me|r)?(?:\s+en\s+(?:internet|la\s+wikipedia|wikipedia))?(?:\s+(?:informaci[oó]n|algo))?(?:\s+(?:sobre|de|acerca\s+de))?|\binvestiga(?:\s+sobre)?|\baprende\s+(?:sobre|de)|(?:^|[¿\s])(?:qu[eé]|qui[eé]n)\s+(?:es|son|fue|era|eran)|\bsabes\s+(?:algo\s+)?(?:de|sobre)|\bqu[eé](?=\s+tiempo\s+(?:hace|har[aá])))\s+(.+)/i;

/** «… búscalo en internet»: lo que hay que buscar va delante. */
const ENCARGO = /^(.+?)[\s,.?!]+b[uú]scalo(?:\s+en\s+internet)?[\s.!]*$/i;

/** «Noticias de ciencia» se busca entero: sin la primera palabra saldría la enciclopedia. */
const NOTICIAS = /\bnoticias\s+(?:de|del|sobre)\s+.+/i;

/** Qué pide buscar la persona, o null. Solo el tema sale del PC, no la frase entera. */
export function temaBuscado(dicho) {
  const tema = (dicho.match(ENCARGO)?.[1] ?? dicho.match(NOTICIAS)?.[0] ?? dicho.match(PETICION)?.[1])
    ?.replace(/^[¿¡\s]+/, '')
    .split(/[.?!;]/)[0]
    .replace(/^(un|una|unos|unas|el|la|los|las)\s+/i, '')
    .trim()
    .slice(0, 80);
  if (!tema || /^(eso|esto|aquello|ello|lo\s+que|mi\b|mis\b|tu\b|tus\b|yo\b|tú\b)/i.test(tema)) return null;
  return tema;
}

const DE_NUEVO = /^(?:(?:vale|s[ií]|venga|pues|oye)[\s,!]+)*(?:(?:me\s+)?(?:puedes|podr[ií]as)\s+)?(?:b[uú]sca(?:lo|la|melo)|buscar(?:lo|la|melo)|(?:lo|la)\s+(?:puedes\s+buscar|buscas))(?:\s+(?:en|por)\s+(?:internet|la\s+web|wikipedia))?(?:\s+por\s+favor)?[\s.?!]*$/i;

/** «¿Puedes buscarlo?»: pide buscar algo que se ha dicho antes. */
export function pideBuscarLoDicho(dicho, nombre = '') {
  const sinNombre = nombre ? dicho.replace(new RegExp(`(?<![\\p{L}])${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])[\\s,!]*`, 'giu'), '') : dicho;
  return DE_NUEVO.test(sinNombre.replace(/^[¿¡\s]+/, ''));
}

/** Una pregunta que se dejó en el aire: «no sé cuánto mide la torre», «¿cómo se hace una tortilla?». */
const PREGUNTA = /(?:\b(?:no s[eé]|quiero saber|me pregunto|sabes)\s+|^[¿¡\s]*)((?:qu[eé]|c[oó]mo|cu[aá]ndo|d[oó]nde|qui[eé]n|cu[aá]nt[oa]s?|por qu[eé])\s+(?!tal\b|vas\b|est[aá]s\b|andas\b)[^.?!]+)/i;

/** De lo dicho antes (lo último primero), qué quería que buscara; o null. Sigue saliendo solo el tema. */
export function temaAnterior(antes, nombre) {
  for (const frase of antes.filter((f) => !pideBuscarLoDicho(f, nombre)).slice(0, 3)) {
    const tema = temaBuscado(frase) ?? frase.match(PREGUNTA)?.[1];
    if (tema) return tema.trim().slice(0, 80);
  }
  return null;
}

/** Quiere lo de internet, no una definición. */
export const pideInternet = (dicho) => /\b(internet|noticias|b[uú]sca\w*|tiempo (?:hace|har[aá]))/i.test(dicho);

const privadas = new BlockList();
for (const [red, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) {
  privadas.addSubnet(red, bits, 'ipv4');
}
for (const [red, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  privadas.addSubnet(red, bits, 'ipv6');
}

/** Impide usar «añadir página» para leer el router u otros servicios de la red local. */
async function comprobarPublica(url, resolver) {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Invalido('Solo se pueden leer páginas web.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let direcciones;
  try {
    direcciones = isIP(host) ? [{ address: host }] : await resolver(host, { all: true });
  } catch {
    throw new Invalido('No encuentro esa página.');
  }
  for (const { address } of direcciones) {
    if (privadas.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) {
      throw new Invalido('Esa dirección es de tu red local: no la leo.');
    }
  }
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', iquest: '¿', iexcl: '¡' };

export function aTexto(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h\d|tr|section|article)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (todo, e) => {
      if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? todo;
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : todo;
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n\n')
    .trim();
}

export function crearInternet({ pedir = fetch, resolver = lookup, buscador } = {}) {
  return {
    /** Los primeros resultados del buscador propio (SearXNG), o null si no hay buscador o no encuentra nada. */
    async buscar(tema) {
      if (!buscador) return null;
      const consulta = new URLSearchParams({ q: tema, format: 'json', language: 'es', safesearch: '2', ...(/^noticias\b/i.test(tema) && { categories: 'news' }) });
      const r = await pedir(`${buscador}/search?${consulta}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`El buscador respondió ${r.status}`);
      const utiles = ((await r.json()).results ?? []).filter((x) => x.content && URL.canParse(x.url)).slice(0, 3);
      if (!utiles.length) return null;
      const sitios = [...new Set(utiles.map((x) => new URL(x.url).hostname.replace(/^www\./, '')))];
      return { titulo: `Internet: ${sitios.join(', ')}`, texto: utiles.map((x) => `${aTexto(x.title ?? '')}: ${aTexto(x.content).slice(0, 200)}`).join('\n') };
    },

    async wikipedia(tema) {
      const consulta = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: tema, gsrlimit: '1',
        prop: 'extracts|info', exintro: '1', explaintext: '1', inprop: 'url',
      });
      const r = await pedir(`https://es.wikipedia.org/w/api.php?${consulta}`, { headers: AGENTE, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`Wikipedia respondió ${r.status}`);
      const pagina = (await r.json()).query?.pages?.[0];
      return pagina?.extract ? { titulo: pagina.title, texto: pagina.extract.slice(0, 4000), fuente: pagina.fullurl } : null;
    },

    async leerPagina(direccion) {
      let url;
      try {
        url = new URL(direccion);
      } catch {
        throw new Invalido('Esa dirección no es válida.');
      }
      for (let salto = 0; salto < 4; salto++) {
        await comprobarPublica(url, resolver);
        let r;
        try {
          r = await pedir(url, { headers: AGENTE, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
        } catch {
          throw new Invalido('No he podido abrir esa página.');
        }
        if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
          url = new URL(r.headers.get('location'), url);
          continue;
        }
        if (!r.ok) throw new Invalido(`La página respondió ${r.status}.`);
        const tipo = r.headers.get('content-type') ?? '';
        if (!/text\/(html|plain)/i.test(tipo)) throw new Invalido('Solo puedo leer páginas de texto.');

        const trozos = [];
        let total = 0;
        for await (const trozo of r.body) {
          trozos.push(trozo);
          total += trozo.length;
          if (total > MAX_PAGINA) break;
        }
        let decodificador;
        try {
          decodificador = new TextDecoder(tipo.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8');
        } catch {
          decodificador = new TextDecoder();
        }
        const crudo = decodificador.decode(Buffer.concat(trozos));
        const titulo = aTexto(crudo.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || url.hostname;
        const texto = /html/i.test(tipo) ? aTexto(crudo) : crudo.trim();
        if (!texto) throw new Invalido('Esa página no tiene texto que pueda leer.');
        return { titulo, texto, fuente: url.href };
      }
      throw new Invalido('Esa página redirige demasiadas veces.');
    },
  };
}
