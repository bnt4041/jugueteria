# El cuerpo de Tester

Un farolillo explorador de cuatro ruedas, diseñado para él: gafas con una ceja levantada, orejas
caídas y un parachoques que es su sonrisa. Mide unos 190 × 155 × 175 mm con antena.

- **Verlo y desmontarlo:** en la Juguetería, elige a Tester y entra en **Cuerpo**. También vale abrir
  `visor.html` con doble clic.
- **Imprimirlo:** `stl/`, ya en postura de impresión.
- **Cambiarlo:** `cuerpo.py` (medidas arriba del todo) o `tester.step` en cualquier CAD.

> Está comprobado en el ordenador, no impreso. Imprime antes `prueba_encajes.stl`.

## Por qué cuesta tumbarlo

La batería va en la panza, los motores a la altura de los ejes y las ruedas, anchas y por fuera.

| Lo inclinas | Vuelve solo hasta |
|---|---|
| De lado | 56° |
| Hacia delante o hacia atrás | 72°, porque apoya en los parachoques |

Es un cálculo en suelo firme, con las ruedas frenadas, unos 890 g y pesos aproximados para los
componentes. Un golpe fuerte arriba o un escalón sí pueden volcarlo.

## Componentes

Los tamaños cambian según el fabricante: mide los tuyos y corrige `cuerpo.py` si no coinciden.

En el visor (sala **Cuerpo**) está cada uno en su sitio: señálalo en la lista o marca **Ver por dentro**.
Las medidas del controlador, el regulador y el portafusible son aproximadas.

| Uds. | Qué | Para qué |
|---|---|---|
| 4 | Motor N20 de 6 V, unas 150 rpm, eje en D de 3 mm (9 o 10 de largo), **sin encoder** | Ruedas (unos 0,5 m/s) |
| 1 | Controlador de dos motores (DRV8833 o TB6612) | Dos motores por lado, en paralelo |
| 2 | Servo SG90 con sus brazos y tornillos | Girar y cabecear |
| 2 | Pantalla redonda GC9A01 de 1,28" **sin táctil** (Waveshare o igual) | Ojos, con la pestaña hacia abajo |
| 1 | XIAO ESP32S3 Sense | Cabeza: ojos, cámara y micrófono |
| 1 | Sensor de distancia VL53L7CX en placa Pololu 3418 (unos 25 US$) | Medir a qué distancia está cada cosa |
| 1 | Waveshare ESP32-S3-Zero | Cuerpo: motores, servo de giro y altavoz |
| 1 | MAX98357A y altavoz de 40 × 20 mm | Voz |
| 1 | Portapilas para dos 18650 en serie (hasta 80 × 41 × 22 mm) | Batería |
| 2 | Celdas 18650 protegidas que quepan en ese portapilas | Batería |
| 1 | Regulador a 5 V y 3 A, interruptor KCD11 y portafusible con fusible de 3 A | Alimentación |

Las celdas protegidas miden unos milímetros más y no entran en todos los portapilas: compra las dos
cosas sabiendo sus medidas. La XIAO se desliza en la cuna de la cara, justo detrás de la nariz. Las
demás placas van en la bandeja, entre sus topes y con cinta de doble cara.
La bandeja lleva una rejilla de agujeros cada 10 mm, así que admite otras placas.

Tornillos: 17 M3×12, 7 M3×8, 6 M3×10 avellanados, 2 M2×10 con tuerca, 2 M2×4 y 8 M1,6×5.
Los M3 muerden directamente el plástico. Además: una cincha de velcro, espuma fina y pegamento.

## Cableado

El esquema está en [cableado.svg](cableado.svg) y en la sala **Cuerpo**. Además de la lista de arriba
hacen falta: 2 diodos 1N5817, un condensador de 1000 µF (10 V), 4 cerámicos de 100 nF y dos
resistencias, de 100 kΩ y 33 kΩ.

- El diodo es obligatorio en la XIAO si se alimenta por el pin de 5 V, y en la ESP32 evita que el USB
  alimente los servos.
- GND común para todo. Motores al 70 % de potencia como mucho: son de 6 V.
- Sin tarjeta SD en la XIAO.
- El sensor de distancia se alimenta del pin 3V3 de la XIAO y gasta unos 100 mA (150 de pico), además
  de la cámara y las pantallas. No está probado: si la XIAO se reinicia, dale 3,3 V aparte.

<!-- pines -->
| Placa | Pin | Va a |
|---|---|---|
| ESP32-S3-Zero | GP4 | DRV8833: IN1 |
| ESP32-S3-Zero | GP5 | DRV8833: IN2 |
| ESP32-S3-Zero | GP6 | DRV8833: IN3 |
| ESP32-S3-Zero | GP7 | DRV8833: IN4 |
| ESP32-S3-Zero | GP13 | DRV8833: EEP |
| ESP32-S3-Zero | GP1 | Medidor de batería: ● |
| ESP32-S3-Zero | GP8 | MAX98357A: BCLK |
| ESP32-S3-Zero | GP9 | MAX98357A: LRC |
| ESP32-S3-Zero | GP10 | MAX98357A: DIN |
| ESP32-S3-Zero | GP2 | Servo de giro: señal |
| ESP32-S3-Zero | GP11 (TX) | XIAO ESP32S3 Sense: D7 (RX) |
| ESP32-S3-Zero | GP12 (RX) | XIAO ESP32S3 Sense: D6 (TX) |
| XIAO ESP32S3 Sense | D0 | Las 2 pantallas: CS izq. |
| XIAO ESP32S3 Sense | D1 | Las 2 pantallas: CS der. |
| XIAO ESP32S3 Sense | D3 | Las 2 pantallas: DC (ambas) |
| XIAO ESP32S3 Sense | D4 | Las 2 pantallas: RST (ambas) |
| XIAO ESP32S3 Sense | D8 | Las 2 pantallas: CLK (ambas) |
| XIAO ESP32S3 Sense | D10 | Las 2 pantallas: DIN (ambas) |
| XIAO ESP32S3 Sense | D6 (TX) | ESP32-S3-Zero: GP12 (RX) |
| XIAO ESP32S3 Sense | D7 (RX) | ESP32-S3-Zero: GP11 (TX) |
| XIAO ESP32S3 Sense | D2 (SDA) | VL53L7CX: SDA |
| XIAO ESP32S3 Sense | D9 (SCL) | VL53L7CX: SCL |
| XIAO ESP32S3 Sense | D5 | Servo de cabeceo: señal |
<!-- /pines -->

## Impresión

Boquilla de 0,4, capa de 0,2 y sin soportes. Son unos 510 g de PETG y 90 g de TPU.
Cada pieza es de un solo color.

| Color | Piezas | Ajustes |
|---|---|---|
| Crema | chasis, tapa, 4 llantas | PETG, 3 paredes, relleno 15 % |
| Menta | casco, cara | PETG, 3 paredes, relleno 15 % |
| Coral | gafas, 2 orejas, 4 tapacubos | PETG, 3 paredes, relleno 15 % |
| Grafito | horquilla, bandeja, puente, anillo, casquillo, 4 abrazaderas | PETG, 3 paredes; la horquilla, 4 y 30 % |
| Coral, blando | 2 parachoques, antena | TPU 95A, 2 paredes, relleno 10 % |
| Grafito, blando | 4 gomas | TPU 95A, 2 paredes, relleno 10 % |

El TPU, desde la bobina externa y despacio: el AMS lite no lo admite. Las ranuras de la cara y de
la tapa quedan algo rugosas por dentro, pero se tapan.

`prueba_encajes.stl` son recortes de las piezas de verdad: motor, ojo, servo, eje de la rueda, la cuna de la XIAO
y la frente con el sensor de distancia.

## Montaje

Suelda y prueba todo fuera del cuerpo antes de cerrarlo.

1. **Motores.** Mételos por dentro, con el eje hacia fuera. Dos M1,6 cada uno y su abrazadera (M3×12).
2. **Batería.** En el centro, con la cincha por las ranuras de la panza. Las celdas, al final.
3. **Parachoques.** Dos M3×12 cada uno, por los hoyuelos.
4. **Ruedas.** Goma sobre llanta, llanta a presión en el eje y tapacubos.
5. **Bandeja.** Cada placa entre sus topes, con cinta de doble cara, y cuatro M3×8. El interruptor, detrás.
6. **Tapa.** El servo de giro y el altavoz, por dentro. Centra el servo a 90° antes de seguir.
7. **Horquilla.** Pon el anillo en su ranura, el brazo doble del servo en la horquilla y atornilla.
8. **Cabeza.** El otro servo, con los M2 desde fuera. La XIAO en su cuna, con la cámara asomando por
   la nariz. Pantallas contra la cara con la pestaña abajo, espuma y el puente (M3×8). El sensor de
   distancia va en los dos tetones de la frente (M2×4), con los agujeros arriba, mirando por la ventana
   y sin el plástico protector del chip.
9. **Unir la cabeza.** Pasa los cables, mete primero el lado del servo, y en el otro pon el casquillo y un M3×12.
   Con el servo a 90° y la cabeza recta, encaja el brazo sencillo por fuera.
10. **Cerrar.** Cara (M3×10), orejas (M3×10), tapa (M3×12), y gafas y antena pegadas.

Límites para el programa: girar ±70°, agachar 20° y levantar 25°. Más allá, choca o pellizca los cables.

Las celdas de litio se cargan fuera, en un cargador para 18650, y nunca sin vigilancia. Pon el
fusible junto a la batería.

## Volver a generar las piezas

Hace falta Python con CadQuery. En este PC ya está en la imagen `microduck-worker`:

```powershell
docker run --rm --network none -v "${PWD}:/w" -w /w --entrypoint python microduck-worker -B cuerpo.py
```

Tarda menos de medio minuto. Avisa si algo no cabe en la cama, si dos piezas chocan (también con la cabeza
girada o inclinada) y recalcula el peso y la estabilidad.
