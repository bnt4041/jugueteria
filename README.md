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

Para llevarla a un servidor, con el portal también en Docker, ver [DEPLOY.md](DEPLOY.md).

## Modelo, voz y vista con Docker

```powershell
docker compose build
```

```powershell
docker compose up -d
```

Levanta cuatro servicios, todos accesibles solo desde este PC: **ollama** (el modelo), **boca**
(Piper, texto a voz), **oido** (Whisper `small`, voz a texto) y **vista** (caras y objetos). La primera vez
construir descarga Python y los modelos de voz y de vista, y hay que bajar el que charla (unos 2 GB):

```powershell
docker compose exec ollama ollama pull llama3.2
```

Después recarga la página. En Windows, Ollama en Docker usa la CPU salvo con gráficas NVIDIA.
Sin los servicios de voz la web funciona igual, con las voces instaladas en el PC y sin micrófono.

## Salas

- **Taller:** nombre, ojos, carácter de partida, cuerpo y reglas.
- **Aula:** un entorno virtual en 3D para conducirlo, entrenarlo y hablar con él; premiar, corregir,
  enseñar y aprobar lo que cree haber aprendido.
- **Biblioteca:** documentos, textos y páginas web que el bot consulta cuando vienen a cuento.
- **Mundo:** una casa de juguete con sucesos. Lo que pasa aquí es *ensayo* y pesa la mitad.

## Entorno virtual

El Aula simula un robot con las medidas de Tester en cinco escenarios: cuarto, obstáculos, eslalon,
rampa y sorpresa. Todo se calcula en el navegador, sin instalar nada.

- **Conducir:** botones, o flechas y W A S D con el foco en el dibujo. Pulsar en el suelo lo manda allí.
  «Empujón» comprueba que aguanta: uno lo tambalea, dos seguidos lo pueden tumbar.
- **Hablar:** «ve a la ventana» o «ve a la pelota» lo mueven de verdad por el cuarto, y con «juega con
  la pelota» va a darle tres toques (en cuartos revueltos a veces se queda en uno o dos).
- **Lo que hay alrededor:** sabe lo que hay en el escenario donde está. «¿Qué ves?», «¿cuántos cilindros
  hay?», «¿hay algún sofá?», «¿de qué color es el sofá?», y «busca la caja amarilla» o «ve a la mesa» le
  llevan hasta allí. «Cuenta los cilindros» también vale, «¿seguro? revisa» lo vuelve a mirar y «recorre el
  cuarto» le hace dar una vuelta. Lo contesta el código, no el modelo, y necesita la cámara (y ruedas para ir). En los
  cuartos importados solo hay cajas y cilindros, sin nombre de mueble.
- **Enseñarle órdenes:** «Enseñar movimiento», bajo cualquier respuesta. Lo llevas al sitio o eliges una
  acción y lo recuerda para esa frase y otras que digan lo mismo. Si le piden ir a un sitio que no
  conoce, lo dice. Se enseña en el escenario en el que estés y cada sitio es de ese escenario; la puerta,
  la ventana, la base y la pelota solo están en el cuarto. Va por palabras: «al lado de la tele» no sirve
  para «junto a la tele».
- **Pestañas:** a la derecha del cuarto, «Hablar», «Moverse» (mandarlo a un sitio, las flechas y practicar)
  y «Memoria» (lo que está por aprobar, recuerdos, órdenes y carácter). Lo que se toca poco del cuarto
  (personas, mover cosas, importar, datos) está en «Preparar el cuarto».
- **Practicar:** de serie solo sabe ir derecho. Al practicar, una red pequeña aprende a corregir ese
  instinto probando miles de intentos en mundos que cambian. Al acabar se examina en 100 mundos que no
  ha visto y decides si se queda con lo aprendido. Se guarda por escenario, en su ficha.
- **Carácter:** la timidez le hace dejar más espacio y la curiosidad, ir más deprisa. Al hablar de cómo
  le ha ido, propone un recuerdo y un cambio de carácter, que esperan tu aprobación.
- **Cuerpo:** sin ruedas no se mueve y sin cámara va a ciegas.
- **Tu habitación:** el cuaderno `kaggle/video-a-escenario.ipynb` saca de un vídeo un `escenario.json`
  aproximado, que se trae con «Preparar el cuarto» → «Importar cuarto». Usa la gráfica gratuita de Kaggle, así que el vídeo sale de tu PC:
  grábalo sin personas ni fotos, y déjalo en privado. El código está en `kaggle/escenario.py`; tras
  cambiarlo, `node kaggle/montar.mjs`.
- **Pantalla completa:** el escenario solo, con sus mandos. La videollamada sigue flotando encima y se
  sale con Esc.

Es una simulación sencilla (`web/simulador.js`). Supone que la cámara mide distancias y que el robot
sabe dónde está y dónde queda la meta. El cuerpo diseñado ya lleva un sensor de distancia, pero aún no
hay programa que lo lea, y sigue faltando una forma de situarse. El rozamiento y la fuerza de los motores
son estimados.

## Ver y reconocer

En el chat del Aula, **Cámara** enciende la del PC y **Adjuntar** manda una foto o un documento de texto.
**Videollamada** enciende las dos cosas a la vez, en una ventana flotante que se arrastra: arriba su
cara, debajo lo que ve, con el nombre sobre quien reconoce, y se habla por voz, con lo que dice en
subtítulos. Sigue abierta hasta que pulses «Colgar». Mientras habláis él te ve, así que «¿quién
soy?» o «esto es mi taza» funcionan sin tocar nada.

- **Enseñarle:** escribe el nombre y pulsa «Es una persona» o «Es un objeto», o díselo: «esto es mi
  taza», «te presento a Carmen», «me llamo Ana». Con tres o cuatro fotos desde distintos lados acierta más.
- **Preguntarle:** «¿qué ves?», «¿quién soy?», «¿qué es esto?», también hablando.
- **Documentos:** .txt, .md, .csv, .json o .html, que van a su biblioteca. PDF todavía no.

Las caras se comparan con SFace y los objetos con DINOv2. Se guardan unos números por foto en
`vista.json` y una miniatura en la ficha y en la charla, todo en tu PC; «Olvidar» borra los de ese
nombre. La cámara solo se analiza cuando preguntas o enseñas algo. No sirve para identificar con
seguridad: puede confundirse.

Si además Ollama tiene `qwen3.5:2b`, describe lo que no le han enseñado. Necesita una versión de Ollama
reciente (con la 0.24 no se puede descargar).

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

### Ajustarlo hablando

Se aplica al momento, sale en la lista de cambios y se quita diciendo «deshaz eso».

| Si le dices | Cambia |
| --- | --- |
| «habla más despacio» / «más agudo», «pon otra voz» | su voz (despacio y grave van juntos) |
| «sé más breve», «explícate más» | una regla sobre lo largo que contesta |
| «sé más gracioso», «sé menos tímido» | ese rasgo, y su punto de partida, 10 puntos |
| «a partir de ahora…», «no vuelvas a…» | una regla nueva |
| «llámame Ana» | cómo te llama |
| «muy bien», «eso está mal», «mejor di…» | como Premiar y Corregir |
| «¿qué has cambiado?» | te lo cuenta |

Además, reírse con él le sube el humor y decirle cosas bonitas, el cariño (dentro del margen).
Esas son frases reconocidas (`server/ajustes.js`), no decisiones del modelo.

**Lo demás lo interpreta la IA** (`server/interpretar.js`): si le dices «corta un poco el rollo»,
contesta y después pregunta «¿Quieres que conteste más corto?». Solo cambia si dices que sí, solo
puede elegir de una lista cerrada de ajustes, y cada sí o no queda apuntado: en Carácter se ve
cuántas veces ha acertado, y las últimas respuestas le sirven de ejemplo la siguiente vez.

Usa un segundo Ollama (`interprete`, puerto 4604) con el mismo modelo, para que no se pise con la
charla. Sin él solo funcionan las frases conocidas. En CPU tarda de 1 a 7 s después de contestar.

## Cuerpo

El cerebro solo recibe lo que las piezas del bot pueden percibir, y solo puede elegir
acciones que ese cuerpo permite. Un cuerpo real usará la misma interfaz (`server/cuerpo.js`).

## Voz

«Voz» escucha, contesta en voz alta y vuelve a escuchar; se detiene tras 12 s de silencio. Con
«Videollamada» es lo mismo, pero con la cámara encendida.
Cada bot tiene su timbre y su tono. El audio no sale del PC ni se guarda.

Sigue escuchando mientras contesta: si le hablas encima, se calla, deja de generar y atiende a lo
nuevo. Con altavoces puede oírse a sí mismo y cortarse solo; en ese caso usa auriculares o
desmarca **Interrumpirle**.

## Internet

Apagado de serie. Si el bot lo tiene y se le pide («¿qué es…?», «busca…», «noticias de…»), consulta
Wikipedia o el buscador propio (el servicio `buscador`, SearXNG, que pregunta a varios): sale del PC
solo el tema. Lo leído se usa en la respuesta y se guarda en su biblioteca si alguien
lo aprueba. «Leer página web» lo lanza siempre una persona y no abre direcciones de la red local.
El modelo nunca elige direcciones.

## Datos

Cada bot es una carpeta en `datos/bots/<id>/`: `ficha.json`, `diario.jsonl` y, según use, `biblioteca.json`
y `vista.json`.
`datos/` está excluida de Git.
