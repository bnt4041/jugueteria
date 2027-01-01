// Voz local: «boca» (Piper) convierte texto en sonido y «oído» (Whisper) al revés.
export class SinVoz extends Error {}

export function crearVoz({ boca = 'http://127.0.0.1:4601', oido = 'http://127.0.0.1:4602', pedir = fetch } = {}) {
  const vivo = async (url) => {
    try {
      return (await pedir(`${url}/health`, { signal: AbortSignal.timeout(800) })).ok;
    } catch {
      return false;
    }
  };
  const llamar = async (url, opciones, quien) => {
    try {
      const r = await pedir(url, { ...opciones, method: 'POST', signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`respondió ${r.status}`);
      return r;
    } catch (error) {
      console.warn(`Fallo de ${quien}: ${error.message}`);
      throw new SinVoz(`No puedo ${quien} ahora. ¿Está en marcha «docker compose up -d»?`);
    }
  };

  return {
    async estado() {
      const [hablar, escuchar] = await Promise.all([vivo(boca), vivo(oido)]);
      return { hablar, escuchar };
    },
    async decir(texto, hablante) {
      const r = await llamar(`${boca}/synthesize`, {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: texto, speaker_id: hablante }),
      }, 'hablar');
      return Buffer.from(await r.arrayBuffer());
    },
    async transcribir(audio, pista) {
      const r = await llamar(`${oido}/transcribe`, { headers: { 'content-type': 'application/octet-stream', ...(pista && { 'x-pista': encodeURIComponent(pista) }) }, body: audio }, 'escuchar');
      return String((await r.json()).texto ?? '').trim();
    },
  };
}
