# La Juguetería

Taller local para diseñar y entrenar petbots. Todo se ejecuta y se guarda en tu PC.

## Arrancar

Necesita Node 22 o posterior. No hay dependencias que instalar.

```powershell
npm start
```

Abre <http://localhost:4600>.

```powershell
npm test
```

## Modelo y voz con Docker

```powershell
docker compose up -d
```

Levanta tres servicios, todos accesibles solo desde este PC: **ollama** (el modelo), **boca**
(Piper, texto a voz) y **oido** (Whisper, voz a texto). La primera vez construye las imágenes de
voz (descarga Python, Piper, Whisper y la voz) y hay que bajar un modelo (unos 2 GB):

```powershell
docker compose exec ollama ollama pull llama3.2
```

Después recarga la página. En Windows, Ollama en Docker usa la CPU salvo con gráficas NVIDIA.
Sin los servicios de voz la web funciona igual, con las voces instaladas en el PC y sin micrófono.

## Salas

- **Taller:** nombre, ojos, carácter de partida, cuerpo y reglas.
- **Aula:** hablar, premiar, corregir, enseñar y aprobar lo que cree haber aprendido.
- **Biblioteca:** documentos, textos y páginas web que el bot consulta cuando vienen a cuento.
- **Mundo:** una casa de juguete con sucesos. Lo que pasa aquí es *ensayo* y pesa la mitad.

## Cerebros

- **Básico:** reglas fijas. Funciona sin instalar nada y sirve para probar la mecánica.
- **Modelo local:** si [Ollama](https://ollama.com) está en marcha y tiene un modelo, se usa solo.
  Para elegir uno concreto, define `JUGUETERIA_MODELO`.

Para que conteste antes, cada frase se ve y se oye en cuanto está escrita, y la ficha se le
adelanta al modelo al abrir el bot y después de cada turno. El modelo no vuelve a leer lo que
coincide con la vez anterior: por eso lo fijo va delante y lo consultado, junto a la pregunta.
El modelo se queda cargado (unos 3 GB de memoria).

## Cuerpos de verdad

[Tester](cuerpos/tester/README.md) tiene un cuerpo con ruedas para imprimir en una Bambu Lab A1 mini:
piezas, lista de la compra, montaje y un visor 3D.

## Cómo cambia el carácter

- Premiar o corregir mueve el rasgo que se notó en la respuesta, y se puede deshacer.
- La experiencia no puede alejar un rasgo más de 25 puntos de su valor de partida.
- Lo que el bot cree haber aprendido no cuenta hasta que alguien lo aprueba.
- El modelo no se reentrena: en cada conversación recibe la ficha.

## Cuerpo

El cerebro solo recibe lo que las piezas del bot pueden percibir, y solo puede elegir
acciones que ese cuerpo permite. Un cuerpo real usará la misma interfaz (`server/cuerpo.js`).

## Voz

«Conversar con voz» escucha, contesta en voz alta y vuelve a escuchar; se detiene tras 12 s de silencio.
Cada bot tiene su timbre y su tono. El audio no sale del PC ni se guarda.

## Internet

Apagado de serie. Si el bot lo tiene y se le pide («¿qué es…?», «busca…»), consulta Wikipedia:
sale del PC solo el tema. Lo leído se usa en la respuesta y se guarda en su biblioteca si alguien
lo aprueba. «Leer página web» lo lanza siempre una persona y no abre direcciones de la red local.
El modelo nunca elige direcciones.

## Datos

Cada bot es una carpeta en `datos/bots/<id>/`: `ficha.json` y `diario.jsonl`.
`datos/` está excluida de Git.
