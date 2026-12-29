// Hilo aparte: entrena sin congelar la página.
import { entrenar, examinar, registrarEscenario } from './simulador.js';

let parar = false;
const respirar = () => new Promise((ok) => setTimeout(ok)); // deja entrar el aviso de parar

onmessage = async ({ data }) => {
  if (data === 'parar') { parar = true; return; }
  const { escenario, plano, pesos, opciones, rondas, semilla } = data;
  if (plano) registrarEscenario(escenario, plano); // este hilo no conoce los importados
  const antes = examinar(escenario, pesos, opciones);
  const curso = entrenar({ escenario, pesos, opciones, rondas, semilla });
  let r = curso.next();
  while (!r.done) {
    postMessage({ progreso: r.value });
    await respirar();
    r = curso.next(!parar);
  }
  postMessage({ fin: { ...r.value, antes, ahora: examinar(escenario, r.value.pesos, opciones) } });
};
