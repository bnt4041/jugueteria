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

## Salas

- **Taller:** nombre, ojos, carácter de partida, cuerpo y reglas.
- **Aula:** hablar, premiar, corregir, enseñar y aprobar lo que cree haber aprendido.
- **Mundo:** una casa de juguete con sucesos. Lo que pasa aquí es *ensayo* y pesa la mitad.

## Cerebros

- **Básico:** reglas fijas. Funciona sin instalar nada y sirve para probar la mecánica.
- **Modelo local:** si [Ollama](https://ollama.com) está en marcha y tiene un modelo, se usa solo.
  Para elegir uno concreto, define `JUGUETERIA_MODELO`.

## Cómo cambia el carácter

- Premiar o corregir mueve el rasgo que se notó en la respuesta, y se puede deshacer.
- La experiencia no puede alejar un rasgo más de 25 puntos de su valor de partida.
- Lo que el bot cree haber aprendido no cuenta hasta que alguien lo aprueba.
- El modelo no se reentrena: en cada conversación recibe la ficha.

## Cuerpo

El cerebro solo recibe lo que las piezas del bot pueden percibir, y solo puede elegir
acciones que ese cuerpo permite. Un cuerpo real usará la misma interfaz (`server/cuerpo.js`).

## Datos

Cada bot es una carpeta en `datos/bots/<id>/`: `ficha.json` y `diario.jsonl`.
`datos/` está excluida de Git.
