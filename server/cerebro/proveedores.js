// Los modelos de fuera, por API. Casi todos hablan como OpenAI; Claude, a su manera.
// Se llaman con fetch: el portal no tiene dependencias.

export const PROVEEDORES = {
  anthropic: { nombre: 'Claude (Anthropic)', url: 'https://api.anthropic.com/v1', donde: 'Estados Unidos' },
  openai: { nombre: 'OpenAI', url: 'https://api.openai.com/v1', donde: 'Estados Unidos' },
  deepseek: { nombre: 'DeepSeek', url: 'https://api.deepseek.com', donde: 'China' },
  openrouter: { nombre: 'OpenRouter', url: 'https://openrouter.ai/api/v1', donde: 'Estados Unidos, y de ahí a quien sirva el modelo' },
  // LM Studio, vLLM, llama.cpp u otro Ollama con gráfica. La dirección la pone el administrador.
  otro: { nombre: 'Otro servidor compatible', url: null, sinClave: true, donde: 'donde esté ese servidor' },
};

/** Dólares por millón de fichas (entrada y salida) de los de Claude, a 10 de diciembre de 2026. */
export const PRECIOS_DE_SERIE = {
  'anthropic:claude-opus-5-6': { entrada: 4, salida: 20 },
  'anthropic:claude-sonnet-5-6': { entrada: 2, salida: 10 },
  'anthropic:claude-haiku-5-5': { entrada: 0.1, salida: 0.5 },
  // A estos pasa la pregunta el relevo si el elegido declina contestar.
  'anthropic:claude-opus-4-8': { entrada: 5, salida: 25 },
  'anthropic:claude-sonnet-5': { entrada: 2, salida: 10 },
};

/** El que se propone al elegir Claude; los demás se escogen de la lista del proveedor. */
export const SUGERIDOS = {
  anthropic: 'claude-opus-5-6',
  openai: '',
  deepseek: 'deepseek-chat',
  openrouter: '',
  otro: '',
};

const ESPERA = 90_000;
/** Los de Claude que, si declinan contestar, pueden pasar la pregunta a otro dentro de la misma llamada. */
const CON_RELEVO = /^claude-(opus-5|sonnet-5-[56]|fable-5-[12])/;

function cabeceras(proveedor, clave) {
  if (proveedor === 'anthropic') return { 'x-api-key': clave, 'anthropic-version': '2026-10-21' };
  return clave ? { authorization: `Bearer ${clave}` } : {};
}

async function fallo(r) {
  const cuerpo = await r.text().catch(() => '');
  let motivo = cuerpo;
  try {
    motivo = JSON.parse(cuerpo).error?.message ?? cuerpo;
  } catch {
    // no era JSON: se enseña tal cual
  }
  return Object.assign(new Error(`respondió ${r.status}: ${String(motivo).slice(0, 300)}`), { estado: r.status });
}

/** Las líneas «data:» de una respuesta que llega a trozos. */
async function* sucesos(respuesta) {
  const decodificar = new TextDecoder();
  let resto = '';
  for await (const trozo of respuesta.body) {
    const lineas = (resto + decodificar.decode(trozo, { stream: true })).split('\n');
    resto = lineas.pop();
    for (const linea of lineas) {
      const dato = linea.startsWith('data:') && linea.slice(5).trim();
      if (!dato || dato === '[DONE]') continue;
      const parte = JSON.parse(dato);
      if (parte.error) throw new Error(parte.error.message ?? 'El proveedor ha cortado la respuesta.');
      yield parte;
    }
  }
}

function peticionOpenAI(proveedor, { modelo, sistema, mensajes, esquema, temperatura, alTexto }, sencilla) {
  const cuerpo = {
    model: modelo,
    messages: [{ role: 'system', content: sistema }, ...mensajes],
    // Con margen para los modelos que piensan antes de hablar.
    [proveedor === 'openai' ? 'max_completion_tokens' : 'max_tokens']: 2000,
    stream: Boolean(alTexto),
  };
  if (alTexto) cuerpo.stream_options = { include_usage: true };
  if (proveedor === 'openrouter') cuerpo.usage = { include: true };
  // Algunos modelos no admiten temperatura o formato: a la segunda se pide sin nada de eso.
  if (!sencilla) {
    if (temperatura !== undefined) cuerpo.temperature = temperatura;
    if (esquema) {
      cuerpo.response_format = proveedor === 'deepseek' ? { type: 'json_object' } : {
        type: 'json_schema',
        json_schema: { name: 'respuesta', strict: true, schema: { ...esquema, additionalProperties: false } },
      };
    }
  }
  return { ruta: '/chat/completions', cuerpo };
}

function peticionClaude({ modelo, sistema, mensajes, esquema, alTexto }, sencilla) {
  // La conversación tiene que empezar por la persona.
  const desde = Math.max(0, mensajes.findIndex((m) => m.role === 'user'));
  // Estos modelos no admiten temperatura. Lo pensado cuenta dentro del tope.
  const cuerpo = { model: modelo, max_tokens: 4000, system: sistema, messages: mensajes.slice(desde), stream: Boolean(alTexto) };
  const extra = {};
  if (!sencilla) {
    // Poco esfuerzo: es una charla y alguien está esperando.
    cuerpo.output_config = { effort: 'low' };
    if (esquema) cuerpo.output_config.format = { type: 'json_schema', schema: { ...esquema, additionalProperties: false } };
    if (CON_RELEVO.test(modelo)) {
      cuerpo.fallbacks = 'default';
      extra['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    }
  }
  return { ruta: '/messages', cuerpo, extra };
}

export function crearExterno({ claves, pedir = fetch }) {
  async function enviar(proveedor, contexto, sencilla, senal) {
    const acceso = claves.acceso(proveedor);
    if (!acceso) throw new Error('falta la clave o la dirección.');
    const { ruta, cuerpo, extra } = proveedor === 'anthropic' ? peticionClaude(contexto, sencilla) : peticionOpenAI(proveedor, contexto, sencilla);
    const tope = AbortSignal.timeout(ESPERA);
    return pedir(`${acceso.url}${ruta}`, {
      method: 'POST',
      // Una redirección se llevaría la clave a otra dirección.
      redirect: 'error',
      headers: { 'content-type': 'application/json', ...cabeceras(proveedor, acceso.clave), ...extra },
      signal: senal ? AbortSignal.any([tope, senal]) : tope,
      body: JSON.stringify(cuerpo),
    });
  }

  async function leerOpenAI(r, contexto, al) {
    let usage;
    if (!contexto.alTexto) {
      const d = await r.json();
      al(d.choices?.[0]?.message?.content ?? '');
      usage = d.usage;
    } else {
      for await (const parte of sucesos(r)) {
        al(parte.choices?.[0]?.delta?.content ?? '');
        usage = parte.usage ?? usage;
      }
    }
    return { entrada: usage?.prompt_tokens, salida: usage?.completion_tokens, coste: usage?.cost };
  }

  async function leerClaude(r, contexto, al) {
    let usage = {};
    let parada;
    let modelo;
    if (!contexto.alTexto) {
      const d = await r.json();
      al((d.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
      ({ usage = {}, stop_reason: parada, model: modelo } = d);
    } else {
      for await (const parte of sucesos(r)) {
        if (parte.type === 'message_start') {
          usage = { ...parte.message.usage };
          modelo = parte.message.model;
        } else if (parte.type === 'content_block_delta' && parte.delta.type === 'text_delta') al(parte.delta.text);
        else if (parte.type === 'message_delta') {
          usage = { ...usage, ...parte.usage };
          parada = parte.delta.stop_reason ?? parada;
        }
      }
    }
    const entrada = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    return { entrada, salida: usage.output_tokens, parada, modelo };
  }

  return {
    listo: (proveedor) => Boolean(claves.acceso(proveedor)),

    /**
     * Una respuesta. `alTexto` recibe todo lo escrito hasta el momento. `alGastar` se llama siempre
     * que el proveedor cuente lo consumido, aunque la respuesta luego no sirva.
     */
    async conversar(proveedor, contexto, { senal, alGastar }) {
      const empezado = Date.now();
      let r = await enviar(proveedor, contexto, false, senal);
      if (r.status === 400) r = await enviar(proveedor, contexto, true, senal);
      if (!r.ok) throw await fallo(r);
      let texto = '';
      const al = (trozo) => {
        if (!trozo) return;
        texto += trozo;
        contexto.alTexto?.(texto);
      };
      const { parada, modelo, ...gasto } = await (proveedor === 'anthropic' ? leerClaude : leerOpenAI)(r, contexto, al);
      // Si ha contestado el relevo, se cuenta como suyo: cobra a su precio.
      await alGastar?.({ ...gasto, modelo: modelo ?? contexto.modelo, ms: Date.now() - empezado });
      if (parada === 'schema_enforcement_failed') throw new Error('la respuesta no tenía la forma pedida.');
      return { texto, declinado: parada === 'refusal' };
    },

    /** Los modelos que ofrece, para elegir. También sirve para saber si la clave vale. */
    async modelos(proveedor) {
      const acceso = claves.acceso(proveedor);
      if (!acceso) throw new Error('falta la clave o la dirección.');
      const r = await pedir(`${acceso.url}/models${proveedor === 'anthropic' ? '?limit=100' : ''}`, {
        redirect: 'error', headers: cabeceras(proveedor, acceso.clave), signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw await fallo(r);
      return ((await r.json()).data ?? []).map((m) => String(m.id)).filter(Boolean).sort().slice(0, 600);
    },
  };
}
