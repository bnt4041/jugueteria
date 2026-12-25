// Ojos locales: «vista» saca los rasgos de una foto y Ollama la describe. Nada sale del PC.
import { OJOS } from './cerebro/ollama.js';

export class SinVista extends Error {}

export function crearVista({ ojo = 'http://127.0.0.1:4603', ollama = 'http://127.0.0.1:11434', pedir = fetch } = {}) {
  const sinVista = () => new SinVista('No puedo mirar ahora. ¿Está en marcha «docker compose up -d»?');

  return {
    async estado() {
      const probar = async (url, vale) => {
        try {
          const r = await pedir(url, { signal: AbortSignal.timeout(1500) });
          return r.ok && vale(await r.json());
        } catch {
          return false;
        }
      };
      const [reconocer, describir] = await Promise.all([
        probar(`${ojo}/health`, (d) => d.ok === true),
        probar(`${ollama}/api/tags`, (d) => (d.models ?? []).some((m) => m.name === OJOS)),
      ]);
      return { reconocer, describir };
    },

    /** Rasgos de las caras (la mayor primero) y de lo que ocupa el centro. */
    async mirar(foto) {
      try {
        const r = await pedir(`${ojo}/mirar`, {
          method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: foto, signal: AbortSignal.timeout(60_000),
        });
        if (!r.ok) throw new Error(`respondió ${r.status}`);
        return await r.json();
      } catch (error) {
        console.warn(`Fallo de la vista: ${error.message}`);
        throw sinVista();
      }
    },

    /** Una o dos frases sobre la foto, o `null` si no hay quien la describa. */
    async describir(base64, pregunta) {
      try {
        const r = await pedir(`${ollama}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(180_000),
          body: JSON.stringify({
            model: OJOS,
            stream: false,
            keep_alive: '10m', // no se queda ocupando memoria para siempre
            options: { num_predict: 90, temperature: 0.2 },
            messages: [{
              role: 'user',
              images: [base64],
              content: `Eres los ojos de un robot mascota. Contesta en español, hablando en primera persona, con una sola frase corta y sin listas. No adivines nombres de personas.\n${pregunta || '¿Qué ves?'}`,
            }],
          }),
        });
        if (!r.ok) throw new Error(`respondió ${r.status}`);
        return String((await r.json()).message?.content ?? '').replace(/\s+/g, ' ').trim() || null;
      } catch (error) {
        console.warn(`Fallo al describir: ${error.message}`);
        return null;
      }
    },
  };
}
