// Elige cerebro y filtra lo que sale: sea cual sea, solo puede usar valores permitidos.
import { EMOCIONES, RASGOS } from '../caracter.js';
import { SUCESOS } from '../cuerpo.js';
import { seLee } from '../frases.js';
import { aprendizajeEvidente, responderBasico } from './basico.js';
import { avisarTexto, crearHistorial, esquemaRespuesta, instrucciones, mensajeActual, textoParcial } from './ollama.js';
import { PROVEEDORES } from './proveedores.js';

export function limpiar(salida, acciones) {
  const texto = String(salida?.texto ?? '').trim().slice(0, 600) || '...';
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

/** De practicar se aprende lo que ha pasado, no lo que el modelo cuente: acertar anima y fallar hace prudente. */
function conPractica(salida, { suceso, texto, bien }) {
  if (suceso !== 'practica') return salida;
  return { ...salida, aprendizaje: texto, rasgoAprendido: bien ? 'curiosidad' : 'timidez' };
}

/** No todos los de fuera respetan el formato: el JSON puede venir envuelto, o no venir. */
export function leerRespuesta(texto) {
  const desde = texto.indexOf('{');
  const hasta = texto.lastIndexOf('}');
  if (desde >= 0 && hasta > desde) {
    try {
      return JSON.parse(texto.slice(desde, hasta + 1));
    } catch {
      // se mira lo que se pueda abajo
    }
  }
  return { texto: textoParcial(texto) || (desde < 0 ? texto : '') };
}

export function crearCerebro({ ollama, externo, ajustes, uso } = {}) {
  let calentando = false;
  let siguiente = null;
  const historial = crearHistorial();

  /** Contesta uno de fuera. Lanza si no ha llegado a decir nada. */
  async function fuera({ proveedor, modelo }, contexto) {
    const { ficha, entrada, acciones, alTexto, senal } = contexto;
    const ia = ajustes.actuales();
    const peticion = {
      modelo,
      sistema: instrucciones(ficha, ia),
      mensajes: [...historial(ficha), { role: 'user', content: mensajeActual(contexto) }],
      esquema: esquemaRespuesta(acciones),
      temperatura: ia.temperatura,
    };
    let dicho = '';
    if (alTexto) {
      peticion.alTexto = (junto) => avisarTexto(junto, (texto, fin) => alTexto((dicho = texto), fin));
    }
    let contado = false;
    const contar = (gasto) => {
      contado = true;
      return uso?.apuntar({ modelo, ...gasto, proveedor, tipo: 'respuesta', bot: ficha.id });
    };
    try {
      const { texto, declinado } = await externo.conversar(proveedor, peticion, { senal, alGastar: contar });
      if (declinado) return { texto: 'De eso prefiero no hablar.', emocion: 'tranquilo' };
      const salida = leerRespuesta(texto);
      if (!seLee(String(salida.texto ?? ''))) throw new Error('la respuesta ha llegado vacía.');
      return salida;
    } catch (error) {
      // Cortado a medias, el proveedor cobra igual y no llega a decir cuánto: se calcula a ojo.
      if (!contado && (senal?.aborted || dicho)) {
        const letras = peticion.sistema.length + peticion.mensajes.reduce((n, m) => n + m.content.length, 0);
        await contar({ entrada: letras / 4, salida: dicho.length / 4 });
      }
      // Si ya ha empezado a hablar, no se cambia de cerebro a mitad de frase.
      if (senal?.aborted || dicho) return { texto: `${dicho.trim()}…`, emocion: 'curioso', accion: 'ninguna', rasgo: 'curiosidad' };
      throw error;
    }
  }

  /** Lo que se hace con cualquier respuesta de un modelo, venga de donde venga. */
  function acabar(bruta, contexto, cerebro, aviso) {
    const salida = limpiar(bruta, contexto.acciones);
    // A veces solo suelta «...». Si no es porque le han cortado, que lo diga con palabras.
    if (!contexto.senal?.aborted && !seLee(salida.texto)) salida.texto = 'No sé qué decir.';
    // Lo que quede por aprobar es lo que ha pasado o lo que le han dicho, nunca lo que cuente el modelo.
    const { tipo, suceso, texto } = contexto.entrada;
    salida.aprendizaje = tipo === 'charla' ? aprendizajeEvidente(texto) : undefined;
    if (tipo === 'suceso' && Object.hasOwn(SUCESOS, suceso)) {
      salida.aprendizaje = `Sé lo que es cuando ${SUCESOS[suceso].toLowerCase()}`;
      salida.rasgoAprendido = salida.rasgo;
    }
    return { ...conPractica(salida, contexto.entrada), cerebro, aviso };
  }

  return {
    /** Adelanta la lectura de la ficha. De una en una, y solo la más reciente. */
    async calentar(ficha) {
      siguiente = ficha;
      if (calentando) return;
      calentando = true;
      while (siguiente) {
        const actual = siguiente;
        siguiente = null;
        // Quien contesta desde fuera no necesita que el de casa vaya leyendo.
        if (externo && ajustes?.eleccion(actual.id)) continue;
        try {
          const modelo = await ollama?.detectar();
          if (modelo) await ollama.calentar(actual, modelo);
        } catch (error) {
          console.warn(`No he podido adelantar la lectura: ${error.message}`);
        }
      }
      calentando = false;
    },

    // Para la zona de IA del administrador.
    modelos: async () => (await ollama?.modelos()) ?? [],
    descarga: () => ollama?.descarga() ?? null,
    descargar: (nombre) => Boolean(ollama?.descargar(nombre)),
    soltar: async (nombre) => ollama?.soltar(nombre),
    borrar: async (nombre) => ollama?.borrar(nombre),

    async estado() {
      const modelo = await ollama?.detectar();
      return modelo ? { tipo: 'ollama', modelo } : { tipo: 'basico' };
    },

    /** Lo que el modelo entiende que le piden cambiar, o null si no hay modelo o no contesta. */
    async interpretar(peticion, senal) {
      const modelo = await ollama?.detectar();
      if (!modelo) return null;
      try {
        return await ollama.interpretar(peticion, modelo, senal);
      } catch (error) {
        if (!senal?.aborted) console.warn(`No he podido interpretarlo: ${error.message}`);
        return null;
      }
    },

    /** Si a este robot le contesta uno de fuera, cómo se llama. */
    deFuera(bot) {
      const eleccion = externo && ajustes?.eleccion(bot);
      return eleccion && externo.listo(eleccion.proveedor) ? PROVEEDORES[eleccion.proveedor].nombre : undefined;
    },
    modelosDe: async (proveedor) => externo.modelos(proveedor),
    /** Una pregunta mínima, para saber si la clave y el modelo valen. */
    async probar(proveedor, modelo) {
      const empezado = Date.now();
      const { texto } = await externo.conversar(proveedor, {
        modelo, sistema: 'Contesta en español con una frase muy corta.', mensajes: [{ role: 'user', content: 'Di hola.' }],
      }, { alGastar: (gasto) => uso?.apuntar({ modelo, ...gasto, proveedor, tipo: 'prueba' }) });
      return { texto: texto.trim().slice(0, 200), ms: Date.now() - empezado };
    },

    async responder(contexto) {
      let aviso;
      const eleccion = externo && ajustes?.eleccion(contexto.ficha.id);
      if (eleccion) {
        const { nombre } = PROVEEDORES[eleccion.proveedor];
        try {
          return acabar(await fuera(eleccion, contexto), contexto, `${nombre}: ${eleccion.modelo}`);
        } catch (error) {
          console.warn(`Fallo de ${nombre}: ${error.message}`);
          aviso = `${nombre} no ha contestado; respondo con el cerebro de este servidor.`;
        }
      }
      const modelo = await ollama?.detectar();
      if (modelo) {
        try {
          return acabar(await ollama.responder(contexto, modelo), contexto, modelo, aviso);
        } catch (error) {
          console.warn(`Fallo del modelo ${modelo}: ${error.message}`);
          aviso = `El modelo ${modelo} no ha contestado; respondo con el cerebro básico.`;
        }
      }
      return { ...conPractica(limpiar(responderBasico(contexto), contexto.acciones), contexto.entrada), cerebro: 'basico', aviso };
    },
  };
}
