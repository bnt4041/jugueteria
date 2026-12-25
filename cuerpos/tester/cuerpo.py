"""Cuerpo de Tester: un farolillo explorador de cuatro ruedas.

Genera los STL en postura de impresión, el conjunto en STEP y los datos del visor, y
comprueba tamaño, choques entre piezas y estabilidad. Necesita Python con CadQuery.

Medidas en mm. x = delante, y = su izquierda, z = arriba, con el suelo en z = 0.
"""
import base64
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cadquery as cq
import numpy as np
from scipy.spatial import ConvexHull

AQUI = Path(__file__).parent
CAMA = 180  # Bambu Lab A1 mini

# --- Lo que hay que medir en tus componentes antes de imprimir ---------------
MOTOR = dict(ancho=12, alto=10, largo=25, eje=3, plano=2.5, sale=10)  # N20
SERVO = dict(largo=22.8, ancho=12.2, alto=22.7, orejas=32.2, tornillos=28, eje=5.35, apoyo=4.3)  # SG90
PANTALLA = dict(vidrio=36, visible=32.4, placa=37.5, largo=40.4)  # GC9A01 de 1,28" sin táctil; pestaña abajo
PILAS = (80, 41, 21.7)  # el portapilas para dos 18650 más grande que entra
INTERRUPTOR = (13.6, 8.9)

# Placas del cuerpo, sobre la bandeja: centro (x, y) y lo que miden a lo largo de x y de y.
PLACAS = {
    'esp32': (-19, -23, 23.5, 18),
    'amplificador': (-19, 23, 19.4, 17.8),
    'drv': (36, -23, 18.5, 16),
    'regulador': (37, 23, 17.8, 20.3),
    'fusible': (-42, 0, 10, 38),
}
XIAO_Z = 91  # borde de abajo de la placa de la cabeza
# Sensor de distancia VL53L7CX (placa Pololu 3418, medidas de su plano), tumbada en la frente:
# 17,8 de ancho por 12,7 de alto, con los agujeros arriba y los pines abajo.
TOF_Z = 131.75  # borde de abajo de la placa
TOF_OJO = TOF_Z + 7.6  # centro del sensor
TOF_AGUJEROS = (6.4, TOF_Z + 10.2)  # (y, z)
TOF_FRENTE = 30.1  # x de la cara del sensor; la placa queda 1,6 por detrás

# Lo que se compra, para la lista del visor: nombre, para qué, medidas en mm y dónde va.
CATALOGO = {
    'motor': ('Motor N20 6 V, 150 rpm', 'Una rueda cada uno', '10 × 12 × 25, eje en D de 3', 'En las cunas del chasis, sin encoder'),
    'drv': ('Controlador DRV8833', 'Mueve los motores, dos por lado', '18,5 × 16 (aprox.)', 'Bandeja, delante a la derecha'),
    'servo': ('Servo SG90', 'Gira y cabecea', '23 × 12 × 23', 'Uno cuelga de la tapa y otro va en la cabeza'),
    'brazo': ('Brazo de servo', 'Vienen con los servos', 'doble y sencillo', 'Encajados en la horquilla'),
    'pantalla': ('Pantalla redonda GC9A01 1,28"', 'Los ojos', 'placa de 37,5 (40,4 con pestaña)', 'Contra la cara, con el puente'),
    'xiao': ('XIAO ESP32S3 Sense', 'Cabeza: ojos, cámara y micrófono', '21 × 17,8 × 15', 'En la cuna de la cara'),
    'tof': ('Sensor de distancia VL53L7CX', 'Mide a qué distancia está cada cosa', '17,8 × 12,7 (Pololu 3418)', 'En la frente, por dentro'),
    'esp32': ('Waveshare ESP32-S3-Zero', 'Cuerpo: motores, servo de giro y voz', '23,5 × 18', 'Bandeja, detrás a la derecha'),
    'amplificador': ('Amplificador MAX98357A', 'Audio para el altavoz', '19,4 × 17,8', 'Bandeja, detrás a la izquierda'),
    'altavoz': ('Altavoz 40 × 20', 'La voz', '40 × 20', 'Bajo la rejilla de la tapa'),
    'portapilas': ('Portapilas 2 × 18650 en serie', 'Sujeta las celdas', 'hasta 80 × 41 × 22', 'En la panza, con la cincha'),
    'celda': ('Celda 18650 protegida', 'Batería', '18,5 × 69', 'En el portapilas'),
    'regulador': ('Regulador a 5 V y 3 A', 'Alimenta placas y servos', '18 × 20 × 9 (aprox.)', 'Bandeja, delante a la izquierda'),
    'fusible': ('Portafusible con fusible de 3 A', 'Protege la batería', '38 × 10 (aprox.)', 'Bandeja, detrás en el centro'),
    'interruptor': ('Interruptor KCD11', 'Encender y apagar', 'hueco de 13,6 × 8,9', 'En la trasera'),
}

# --- Proporciones ------------------------------------------------------------
PARED = 2.4
LARGO, ANCHO = 150, 100
BAJO, BORDE, TECHO = 14, 62, 72  # panza, unión con la tapa y parte alta de la tapa
R_RUEDA, ANCHO_RUEDA, Y_RUEDA = 37, 26, 51.2
X_EJE = 50
CUELLO = 8  # x del giro de la cabeza
EJE_CABEZA = 117
AGACHA, LEVANTA, GIRO = 20, 25, 70  # grados que puede moverse la cabeza
CAB_Y, CAB_Z = 104, 60
CAB_ATRAS, CAB_UNION, CAB_FRENTE = -18, 30.4, 34
OJO_Y, OJO_Z = 23, EJE_CABEZA + 3
ROSCA, PASO = 1.4, 1.7  # radios: M3 que muerde el plástico y M3 que pasa
LADOS = (1, -1)
ESQUINAS = [(a, b) for a in LADOS for b in LADOS]


def caja(x0, x1, y0, y1, z0, z1):
    return cq.Workplane().box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))


def cil(radio, desde, hasta, eje='z', en=(0, 0)):
    """Cilindro a lo largo de un eje; `en` son las otras dos coordenadas, en orden."""
    a, b = en
    punto, direccion = {
        'x': ((desde, a, b), (1, 0, 0)),
        'y': ((a, desde, b), (0, 1, 0)),
        'z': ((a, b, desde), (0, 0, 1)),
    }[eje]
    return cq.Workplane(obj=cq.Solid.makeCylinder(radio, hasta - desde, cq.Vector(*punto), cq.Vector(*direccion)))


def cono(r1, r2, desde, hasta, eje, en):
    a, b = en
    punto = {'x': (min(desde, hasta), a, b), 'y': (a, min(desde, hasta), b), 'z': (a, b, min(desde, hasta))}[eje]
    direccion = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[eje]
    if hasta < desde:
        r1, r2 = r2, r1
    return cq.Workplane(obj=cq.Solid.makeCone(r1, r2, abs(hasta - desde), cq.Vector(*punto), cq.Vector(*direccion)))


def redondeada(largo, ancho, z0, z1, radio):
    return cq.Workplane().workplane(offset=z0).rect(largo, ancho).extrude(z1 - z0).edges('|Z').fillet(radio)


def sector(r1, r2, a1, a2, alto):
    """Trozo de corona entre dos ángulos (grados), en el plano XY."""
    p = lambda r, a: (r * math.cos(math.radians(a)), r * math.sin(math.radians(a)))
    m = (a1 + a2) / 2
    return (cq.Workplane().moveTo(*p(r1, a1)).lineTo(*p(r2, a1)).threePointArc(p(r2, m), p(r2, a2))
            .lineTo(*p(r1, a2)).threePointArc(p(r1, m), p(r1, a1)).close().extrude(alto))


def a_la_cara(pieza):
    """Lo dibujado en XY y hacia +z pasa al plano de la cara: (x, y, z) -> (z, x, y)."""
    return pieza.rotate((0, 0, 0), (0, 0, 1), 90).rotate((0, 0, 0), (0, 1, 0), 90)


# --- Chasis -------------------------------------------------------------------

def chasis():
    solido = redondeada(LARGO, ANCHO, BAJO, BORDE, 14).faces('<Z').edges().chamfer(5)
    c = solido.cut(redondeada(LARGO - 2 * PARED, ANCHO - 2 * PARED, BAJO + PARED, BORDE + 1, 14 - PARED)
              .faces('<Z').edges().chamfer(4))
    z_motor = R_RUEDA - MOTOR['alto'] / 2
    hueco = MOTOR['ancho'] / 2 + 0.15
    dentro = ANCHO / 2 - PARED
    for sx, sy in ESQUINAS:
        x, y = sx * X_EJE, sorted((sy * 24, sy * (dentro + 0.1)))
        c = c.union(caja(x - 14.2, x + 14.2, *y, BAJO + 1, z_motor + MOTOR['alto'] - 0.3).intersect(solido))
        c = c.cut(caja(x - hueco, x + hueco, *sorted((sy * 20, sy * dentro)), z_motor, BORDE))
        for d in LADOS:
            c = c.cut(cil(ROSCA, 28, 45, en=(x + d * 10.4, sy * 36)))
            c = c.cut(cil(0.95, *sorted((sy * 45, sy * 52)), 'y', (x + d * 4.5, R_RUEDA)))
        c = c.cut(cil(2.5, *sorted((sy * 45, sy * 52)), 'y', (x, R_RUEDA)))
        # Columnas de la tapa y del parachoques, pegadas a la pared de delante o de atrás.
        pared = lambda a: sorted((sx * a, sx * 73))
        c = c.union(caja(*pared(64.2), *sorted((sy * 25.8, sy * 34.2)), BAJO + 1, BORDE).intersect(solido))
        c = c.union(caja(*pared(65.5), *sorted((sy * 30, sy * 41)), BAJO + 1, 47).intersect(solido))
        c = c.cut(cil(ROSCA, 49, BORDE + 1, en=(sx * 67.4, sy * 30)))
        c = c.cut(cil(ROSCA, *sorted((sx * 66.5, sx * 76)), 'x', (sy * 36, 41.5)))
        c = c.union(caja(sx * 24 - 4.5, sx * 24 + 4.5, *sorted((sy * 37, sy * (dentro + 0.1))), BAJO + 1, 48).intersect(solido))
        c = c.cut(cil(ROSCA, 36, 49, en=(sx * 24, sy * 41.5)))
        c = c.cut(caja(sx * 20 - 8, sx * 20 + 8, *sorted((sy * 21, sy * 23.8)), BAJO - 1, BAJO + 4))  # cincha
    for sx in LADOS:
        tope = PILAS[0] / 2 + 0.6
        c = c.union(caja(*sorted((sx * tope, sx * (tope + 2.2))), -12, 12, BAJO + 1, 25))
    # Detrás: interruptor y paso de cable para programar.
    a, h = INTERRUPTOR
    c = c.cut(caja(-76, -70, -a / 2, a / 2, 54 - h / 2, 54 + h / 2))
    return c.cut(caja(-76, -70, -23, -11, 50.5, 57.5))


def abrazadera():
    c = caja(-13.5, 13.5, -6, 6, 0, 5).edges('|Z').fillet(3)
    for d in LADOS:
        c = c.cut(cil(PASO, -1, 6, en=(d * 10.4, 0))).cut(cil(3.1, 2, 6, en=(d * 10.4, 0)))
    return c.translate((X_EJE, 36, R_RUEDA + MOTOR['alto'] / 2))


def bandeja():
    c = redondeada(120, 93, 48, 50.4, 5)
    s = CUELLO + SERVO['eje']
    servo = (s - 13.5, s + 13.5, -8.5, 8.5)
    c = c.cut(caja(*servo, 40, 60)).cut(caja(-61, -51, -9, 9, 40, 60))  # servo e interruptor
    for sx, sy in ESQUINAS:
        c = c.cut(cil(PASO, 40, 60, en=(sx * 24, sy * 41.5)))
        c = c.cut(caja(sx * 55 - 3, sx * 55 + 3, sy * 20 - 9, sy * 20 + 9, 40, 60))  # cables
    puntos = [(x, y) for x in range(-50, 51, 10) for y in range(-30, 31, 10)
              if not (servo[0] - 4 < x < servo[1] + 4 and abs(y) < 12) and not (abs(x) == 50 and abs(y) < 32)]
    c = c.cut(cq.Workplane().workplane(offset=40).pushPoints(puntos).circle(1.6).extrude(20))
    for x, y, a, b in PLACAS.values():
        h = 0.25
        dentro = caja(x - a / 2 - h, x + a / 2 + h, y - b / 2 - h, y + b / 2 + h, 40, 60)
        for sx, sy in ESQUINAS:
            ex, ey = x + sx * (a / 2 + h), y + sy * (b / 2 + h)
            tope = caja(*sorted((ex - sx * 3, ex + sx * 1.2)), *sorted((ey - sy * 3, ey + sy * 1.2)), 50.3, 52.4)
            c = c.union(tope.cut(dentro))
    return c


def hueco_servo(gira):
    """Hueco de la torre del SG90, con el eje en el origen y mirando a +z."""
    e = cil(6.2, -4, 4).union(caja(0, 9, -3.4, 3.4, -4, 4)).union(cil(3.4, -4, 4, en=(9, 0)))
    return e.rotate((0, 0, 0), (0, 0, 1), gira)


def tapa():
    dentro = TECHO - PARED
    c = redondeada(LARGO, ANCHO, BORDE, TECHO, 14).faces('>Z').edges().chamfer(6)
    c = c.cut(redondeada(LARGO - 2 * PARED, ANCHO - 2 * PARED, BORDE - 1, dentro, 14 - PARED)
              .faces('>Z').edges().chamfer(4.6))
    # Labio que centra la tapa en el chasis.
    labio = redondeada(LARGO - 2 * PARED + 0.4, ANCHO - 2 * PARED + 0.4, BORDE, 67, 11.8)
    labio = labio.union(redondeada(LARGO - 2 * PARED - 0.5, ANCHO - 2 * PARED - 0.5, 59, BORDE, 11.4))
    labio = labio.cut(redondeada(LARGO - 2 * PARED - 3.8, ANCHO - 2 * PARED - 3.8, 58, 66, 9.8))
    # Nace de la pared a 45 grados: la tapa se imprime boca abajo.
    labio = labio.cut(redondeada(LARGO - 2 * PARED + 0.4, ANCHO - 2 * PARED + 0.4, 64.9, 67, 11.8).faces('<Z').edges().chamfer(2.09))
    for sx, sy in ESQUINAS:
        labio = labio.cut(caja(*sorted((sx * 62, sx * 74)), *sorted((sy * 25, sy * 35)), 58, BORDE))
    c = c.union(labio)
    solido = redondeada(LARGO, ANCHO, BORDE, TECHO, 14).faces('>Z').edges().chamfer(6)
    for sx, sy in ESQUINAS:
        p = (sx * 67.4, sy * 30)
        c = c.union(cil(5, BORDE, TECHO, en=p).intersect(solido))
        c = c.cut(cil(PASO, 58, 74, en=p)).cut(cil(3.2, 66, 74, en=p))
    # Servo que gira la cabeza, colgado por dentro.
    c = c.cut(hueco_servo(0).translate((CUELLO, 0, TECHO - 1)))
    for d in LADOS:
        x = CUELLO + SERVO['eje'] + d * SERVO['tornillos'] / 2
        interior = x - d * 2.3
        c = c.union(caja(*sorted((interior, interior + d * 6)), -5.5, 5.5, dentro - SERVO['apoyo'], dentro + 0.1))
        c = c.cut(cil(0.85, dentro - SERVO['apoyo'] - 1, dentro + 1.2, en=(x, 0)))
    c = c.cut(sector(14, 18.5, 180 - GIRO, 180 + GIRO, 8).translate((CUELLO, 0, 66)))  # cables de la cabeza
    ranura = cil(25, TECHO - 0.5, TECHO + 1, en=(CUELLO, 0)).cut(cil(20.5, TECHO - 1, TECHO + 2, en=(CUELLO, 0)))
    c = c.cut(ranura)
    # Altavoz de 40 x 20 bajo la rejilla.
    marco = caja(-56.8, -33.2, -21.8, 21.8, dentro - 3, dentro + 0.1).cut(caja(-55.3, -34.7, -20.3, 20.3, 60, dentro + 1))
    c = c.union(marco)
    for i in range(-2, 3):
        c = c.cut(caja(-45 + i * 4 - 1.1, -45 + i * 4 + 1.1, -15 + abs(i) * 2, 15 - abs(i) * 2, 60, 80))
    return c


def anillo():
    return cil(24.8, 71.5, 73.8, en=(CUELLO, 0)).cut(cil(20.7, 70, 75, en=(CUELLO, 0)))


# --- Ruedas (delantera izquierda; dibujadas a lo largo de z, cara interior en 0) --

def a_su_sitio(pieza):
    return pieza.rotate((0, 0, 0), (1, 0, 0), -90).translate((X_EJE, Y_RUEDA, R_RUEDA))


def resalte(radio, holgura=0.0):
    """Nervio central que impide que la goma se salga."""
    h = holgura
    return (cq.Workplane('XZ').polyline([(radio - 3, 9.5 - h), (radio, 9.5 - h), (radio + 1.2 + h, 11 - h),
                                         (radio + 1.2 + h, 15 + h), (radio, 16.5 + h), (radio - 3, 16.5 + h)])
            .close().revolve(360, (0, 0, 0), (0, 1, 0)))


def llanta():
    r = cil(31, 0, ANCHO_RUEDA).union(resalte(31))
    r = r.cut(cil(26.8, 3, 40)).cut(cil(28.2, 21.6, 40))
    r = r.union(cil(7, 0, 9)).union(cono(11, 7, 3, 7, 'z', (0, 0)))
    for i in range(5):
        a = math.radians(72 * i)
        r = r.cut(cil(5, -1, 4, en=(18.5 * math.cos(a), 18.5 * math.sin(a))))
    eje = cil(MOTOR['eje'] / 2 + 0.06, -1, 12).intersect(caja(-5, MOTOR['plano'] - MOTOR['eje'] / 2 + 0.06, -5, 5, -1, 12))
    return a_su_sitio(r.cut(eje).cut(cono(2.2, 1.5, -0.01, 0.7, 'z', (0, 0))))


def goma():
    g = cil(R_RUEDA, 0, ANCHO_RUEDA).edges().chamfer(2.5)
    g = g.cut(cil(31, -1, 30)).cut(resalte(31, 0.1))
    tacos = 18
    muescas = []
    for i in range(tacos):
        for z0, z1, giro in ((-1, 11.5, 0), (14.5, 27, 0.5)):
            muescas.append(caja(R_RUEDA - 2, R_RUEDA + 2, -1.7, 1.7, z0, z1)
                           .rotate((0, 0, 0), (0, 0, 1), 360 / tacos * (i + giro)).val())
    return a_su_sitio(g.cut(cq.Workplane(obj=cq.Compound.makeCompound(muescas))))


def tapacubos():
    t = cil(28.05, 21.7, ANCHO_RUEDA).faces('>Z').edges().chamfer(0.8)
    t = t.cut(cil(26, 20, 23.6))
    for i in range(5):
        a = 72 * i
        petalo = cil(4.6, 20, 30, en=(17.5, 0)).union(cil(2.6, 20, 30, en=(10.5, 0)))
        petalo = petalo.union(cq.Workplane().workplane(offset=20).polyline(
            [(10.5, -2.6), (17.5, -4.6), (17.5, 4.6), (10.5, 2.6)]).close().extrude(10))
        t = t.cut(petalo.rotate((0, 0, 0), (0, 0, 1), a))
    return a_su_sitio(t)


# --- Parachoques-sonrisa -------------------------------------------------------

def parachoques():
    # Una sonrisa de 14 mm de grueso que acaba en los tornillos, que hacen de hoyuelos.
    y, z, medio = 36, 41.5, 27
    radio = (y ** 2 + (z - medio) ** 2) / (2 * (z - medio))
    a = math.degrees(math.asin(y / radio))
    p = sector(radio - 7, radio + 7, -90 - a, -90 + a, 20).translate((0, medio + radio, 0))
    for sy in LADOS:
        p = p.union(cil(7, 0, 20, en=(sy * y, z)))
    p = a_la_cara(p.clean().faces('>Z').edges().fillet(4)).translate((LARGO / 2, 0, 0))
    for sy in LADOS:
        p = p.cut(cil(PASO, 70, 100, 'x', (sy * 36, 41.5))).cut(cil(3.4, 79, 100, 'x', (sy * 36, 41.5)))
    return p


# --- Horquilla y orejas ---------------------------------------------------------

BRAZOS = {1: (54, 60), -1: (55.5, 61.5)}  # el hueco de más permite meter la cabeza


def horquilla():
    z0, z1 = 74, 80
    h = cil(26, z0, z1, en=(0, 0)).union(caja(-12, 12, -61.5, 60, z0, z1))
    for sy, (a, b) in BRAZOS.items():
        y = sorted((sy * a, sy * b))
        h = h.union(caja(-12, 12, *y, z0, EJE_CABEZA)).union(cil(14, *y, 'y', (0, EJE_CABEZA)))
        cartela = (cq.Workplane('YZ').polyline([(sy * (a + 1), z1 - 1), (sy * (a - 7), z1 - 1), (sy * (a - 7), z1), (sy * a, z1 + 7),
                                               (sy * (a + 1), z1 + 7)]).close().extrude(12, both=True))
        h = h.union(cartela).cut(cil(ROSCA, *sorted((sy * 50, sy * 70)), 'y', (0, EJE_CABEZA - 28)))
    # Brazos de servo encajados: el de abajo es doble y el del lado izquierdo, sencillo.
    h = h.cut(cil(3.9, 70, 90)).cut(redondeada(6.6, 35, z1 - 3.4, 90, 3))
    a, b = BRAZOS[1]
    h = h.cut(cil(3.9, 50, 70, 'y', (0, EJE_CABEZA)))
    h = h.cut(caja(-3.3, 3.3, b - 3.4, 70, EJE_CABEZA - 20, EJE_CABEZA)).cut(cil(3.9, b - 3.4, 70, 'y', (0, EJE_CABEZA)))
    a, b = BRAZOS[-1]
    h = h.cut(cil(PASO, -70, -50, 'y', (0, EJE_CABEZA))).cut(cil(4, -70, -(b - 3.4), 'y', (0, EJE_CABEZA)))
    h = h.cut(caja(-20.5, -13, -5, 5, 70, 90))  # cables
    return h.translate((CUELLO, 0, 0))


def oreja(lado=1):
    o = (cq.Workplane().circle(15).extrude(5)
         .union(cq.Workplane().polyline([(-14.6, -3.4), (14.6, -3.4), (9.6, -30), (-9.6, -30)]).close().extrude(5))
         .union(cil(9.8, 0, 5, en=(0, -29))))
    o = o.faces('>Z').edges().chamfer(1.6)
    o = o.cut(cil(PASO, -1, 9, en=(0, -28))).cut(cono(PASO, 3.4, 3.2, 5.01, 'z', (0, -28)))
    o = o.cut(cil(8, 4.2, 9).cut(cil(5, 0, 10)))
    o = o.rotate((0, 0, 0), (1, 0, 0), 90)  # mira a -y
    y = BRAZOS[lado][1]
    if lado == 1:
        o = o.rotate((0, 0, 0), (0, 0, 1), 180)
    return o.translate((CUELLO, lado * y, EJE_CABEZA))


def casquillo():
    a, b = CAB_Y / 2, BRAZOS[-1][0]
    return cil(4.5, -b + 0.1, -a, 'y', (CUELLO, EJE_CABEZA)).cut(cil(PASO + 0.05, -60, -50, 'y', (CUELLO, EJE_CABEZA)))


# --- Cabeza ----------------------------------------------------------------------

def perfil_cabeza(menos, desde, hasta):
    return (cq.Workplane('YZ').rect(CAB_Y - 2 * menos, CAB_Z - 2 * menos).extrude(hasta - desde)
            .edges('|X').fillet(16 - menos).translate((desde, 0, EJE_CABEZA)))


def casco():
    solido = perfil_cabeza(0, CAB_ATRAS, CAB_UNION).faces('<X').edges().chamfer(8)
    c = solido.cut(perfil_cabeza(PARED, CAB_ATRAS + PARED, CAB_UNION + 1).faces('<X').edges().chamfer(6.6))
    dentro = CAB_Y / 2 - PARED
    ancho = SERVO['ancho'] / 2
    extra = cq.Workplane()
    piezas = []
    for sy, sz in ESQUINAS:
        y, z = sy * 43.5, EJE_CABEZA + sz * 21.5
        piezas.append(cil(4.2, CAB_UNION - 8, CAB_UNION, 'x', (y, z)))
        # Remate inclinado hacia la esquina, para imprimir sin soportes.
        c1 = cq.Wire.makeCircle(4.2, cq.Vector(CAB_UNION - 8, y, z), cq.Vector(1, 0, 0))
        c2 = cq.Wire.makeCircle(2.5, cq.Vector(CAB_UNION - 15.2, y + sy * 5.5, z + sz * 5.5), cq.Vector(1, 0, 0))
        piezas.append(cq.Workplane(obj=cq.Solid.makeLoft([c2, c1])))
    # Apoyos del servo y del eje libre: nervios que nacen de la pared de atrás.
    centro = EJE_CABEZA + SERVO['eje']
    for d in LADOS:
        z = centro + d * SERVO['tornillos'] / 2
        interior = z - d * 2.3
        piezas.append(caja(CAB_ATRAS + 1, CUELLO + ancho, dentro - SERVO['apoyo'], dentro + 0.1, *sorted((interior, interior + d * 6))))
    piezas.append(caja(CAB_ATRAS + 1, CUELLO + 5, -dentro - 0.1, -41, EJE_CABEZA - 5, EJE_CABEZA + 5))
    for p in piezas:
        c = c.union(p.intersect(solido))
    # La caja del servo llega justo donde la pared empieza a curvarse.
    c = c.cut(caja(CUELLO - ancho - 0.3, CUELLO + ancho + 0.3, 40, dentro, centro - SERVO['largo'] / 2 - 0.25, centro + SERVO['largo'] / 2 + 0.25))
    for sy, sz in ESQUINAS:
        c = c.cut(cil(ROSCA, CAB_UNION - 11, CAB_UNION + 1, 'x', (sy * 43.5, EJE_CABEZA + sz * 21.5)))
    for d in LADOS:
        p = (CUELLO, centro + d * SERVO['tornillos'] / 2)
        c = c.cut(cil(1.15, 40, 60, 'y', p)).cut(cil(2.2, 49, 60, 'y', p))
    # (x, y) -> (z, x): el saliente de la torre mira hacia arriba.
    torre = hueco_servo(0).rotate((0, 0, 0), (0, 1, 0), -90).rotate((0, 0, 0), (0, 0, 1), -90)
    c = c.cut(torre.translate((CUELLO, dentro + 1, EJE_CABEZA)))
    c = c.cut(cil(ROSCA, -60, -42, 'y', (CUELLO, EJE_CABEZA)))
    c = c.cut(caja(-13, -1, -8, 8, EJE_CABEZA - 34, EJE_CABEZA - 24))  # cables
    c = c.cut(cil(2.65, 130, 150, en=(-0.2, -30)))  # antena
    for i in (-1, 0, 1):
        c = c.cut(caja(-20, -10, -15, 15, EJE_CABEZA + i * 7 - 1.4, EJE_CABEZA + i * 7 + 1.4))
    return c


def cara():
    c = perfil_cabeza(0, CAB_UNION, CAB_FRENTE)
    # Barbilla recortada, para que pueda agacharse sin tocar la horquilla.
    c = c.cut(cq.Workplane('XZ').polyline([(CAB_UNION, EJE_CABEZA - 31), (CAB_FRENTE + 1, EJE_CABEZA - 31),
                                           (CAB_FRENTE + 1, EJE_CABEZA - 25.4)]).close().extrude(60, both=True))
    c = c.cut(silueta_gafas(0.2).translate((CAB_FRENTE - 0.8, 0, OJO_Z)))
    for sy in LADOS:
        ojo = (sy * OJO_Y, OJO_Z)
        c = c.cut(cil(PANTALLA['visible'] / 2 + 0.2, 0, 50, 'x', ojo))
        c = c.cut(cil(PANTALLA['vidrio'] / 2 + 0.3, 0, CAB_UNION + 1.4, 'x', ojo))
        for sz in LADOS:
            p = (sy * 43.5, EJE_CABEZA + sz * 21.5)
            c = c.cut(cil(PASO, 0, 50, 'x', p)).cut(cono(PASO, 3.4, CAB_FRENTE - 1.7, CAB_FRENTE + 0.01, 'x', p))
    c = c.cut(cil(4.2, 0, 50, 'x', (0, EJE_CABEZA - 18)))  # nariz: la cámara
    c = c.cut(cil(0.9, 0, 50, 'x', (5.5, EJE_CABEZA - 23)))  # micrófono
    # Sensor de distancia: ventana abierta hacia fuera y dos tetones donde atornillarlo.
    c = c.cut(piramide(TOF_FRENTE, CAB_FRENTE + 0.05, (1.8, 3.0), 35, TOF_OJO))
    for sy in LADOS:
        p = (sy * TOF_AGUJEROS[0], TOF_AGUJEROS[1])
        c = c.union(cil(1.9, TOF_FRENTE - 1.6, CAB_UNION + 0.1, 'x', p)).cut(cil(0.85, TOF_FRENTE - 1.7, 32.6, 'x', p))
    for p, r in (((45.4, OJO_Z), 3.2), ((-45.4, OJO_Z), 3.2), ((0, OJO_Z + 6), 3.4)):
        c = c.union(cil(r, CAB_UNION - 9, CAB_UNION + 0.1, 'x', p)).cut(cil(ROSCA, CAB_UNION - 10, CAB_UNION - 0.5, 'x', p))
    # Cuna de la XIAO: se desliza desde arriba por dos ranuras.
    for sy in LADOS:
        pared = caja(19.6, CAB_UNION + 0.1, *sorted((sy * 9.15, sy * 10.45)), XIAO_Z - 1.4, XIAO_Z + 13)
        ranura = caja(20.6, 22.25, *sorted((sy * 8, sy * 9.75)), XIAO_Z - 0.05, XIAO_Z + 30)
        c = c.union(pared.cut(ranura))
    return c


def puente():
    """Sujeta las dos pantallas contra la cara, con espuma en medio."""
    x0, x1 = CAB_UNION - 12, CAB_UNION - 9
    p = caja(x0, x1, -48.6, 48.6, OJO_Z - 9, OJO_Z + 10).edges('|X').fillet(3)
    for y, z in ((45.4, OJO_Z), (-45.4, OJO_Z), (0, OJO_Z + 6)):
        p = p.cut(cil(PASO, 0, 40, 'x', (y, z)))
    for sy in LADOS:
        p = p.cut(cil(6.5, 0, 40, 'x', (sy * OJO_Y, OJO_Z)))
    # Muesca por donde asoma la XIAO.
    p = p.cut(caja(x0 - 1, x1 + 1, -9.6, 9.6, OJO_Z - 10, XIAO_Z + 23))
    return p


def piramide(desde, hasta, medio, angulo, z):
    """Se abre hacia delante desde un rectángulo de medio ancho y medio alto `medio`."""
    crece = (hasta - desde) * math.tan(math.radians(angulo))
    caras = []
    for x, extra in ((desde, 0), (hasta, crece)):
        y, h = medio[0] + extra, medio[1] + extra
        puntos = [cq.Vector(x, a * y, z + b * h) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        caras.append(cq.Wire.makePolygon(puntos, close=True))
    return cq.Workplane(obj=cq.Solid.makeLoft(caras, True))


def silueta_gafas(holgura=0.0, alto=2.8):
    h = holgura
    g = cq.Workplane()
    for sy in LADOS:
        g = g.union(cil(20.3 + h, 0, alto, en=(sy * OJO_Y, 0)))
    g = g.union(caja(-6, 6, 4 - h, 9 + h, 0, alto))
    g = g.union(sector(19, 25 + h, 48 - 2 * h, 128 + 2 * h, alto).translate((OJO_Y, 0, 0)))
    for sy in LADOS:
        g = g.cut(cil(16.5 - h, -1, 9, en=(sy * OJO_Y, 0)))
    return a_la_cara(g)


def gafas():
    # Una ceja tranquila y la otra levantada: es un bot curioso.
    # Acaban antes del centro para no tapar al sensor de distancia.
    cejas = (sector(17, 20.3, 45, 140, 9).translate((-OJO_Y, 0, 0))
             .union(sector(21.8, 25, 48, 124, 9).translate((OJO_Y, 0, 0))))
    return silueta_gafas().union(a_la_cara(cejas)).translate((CAB_FRENTE - 0.8, 0, OJO_Z))


def antena():
    bola = cq.Workplane().sphere(6.5).translate((0, 30, 0)).intersect(caja(-10, 10, 0, 50, -2, 20))
    a = caja(-1.8, 1.8, 0, 27, -2, 1.6).union(bola)
    # Tumbada en la cama; en su sitio, de pie sobre la cabeza y con lo plano hacia atrás.
    return a.rotate((0, 0, 0), (1, 0, 0), 90).rotate((0, 0, 0), (0, 0, 1), 90).translate((0, -30, EJE_CABEZA + 23.5))


# --- Catálogo ---------------------------------------------------------------------
# nombre: (función, cuántas, material, color, giro para imprimir, explosión en el visor)
X, Y = (1, 0, 0), (0, 1, 0)
PIEZAS = {
    'chasis': (chasis, 1, 'PETG', 'crema', None, (0, 0, 0)),
    'abrazadera': (abrazadera, 4, 'PETG', 'grafito', None, (0, 0, 26)),
    'bandeja': (bandeja, 1, 'PETG', 'grafito', None, (0, 0, 44)),
    'tapa': (tapa, 1, 'PETG', 'crema', (X, 180), (0, 0, 78)),
    'anillo': (anillo, 1, 'PETG', 'grafito', None, (0, 0, 92)),
    'llanta': (llanta, 4, 'PETG', 'crema', (X, 90), (0, 34, 0)),
    'goma': (goma, 4, 'TPU', 'grafito', (X, 90), (0, 66, 0)),
    'tapacubos': (tapacubos, 4, 'PETG', 'coral', (X, -90), (0, 100, 0)),
    'parachoques': (parachoques, 2, 'TPU', 'coral', (Y, -90), (45, 0, 0)),
    'horquilla': (horquilla, 1, 'PETG', 'grafito', None, (0, 0, 112)),
    'oreja_izquierda': (lambda: oreja(1), 1, 'PETG', 'coral', (X, 90), (0, 48, 130)),
    'oreja_derecha': (lambda: oreja(-1), 1, 'PETG', 'coral', (X, -90), (0, -48, 130)),
    'casquillo': (casquillo, 1, 'PETG', 'grafito', (X, 90), (0, -16, 135)),
    'casco': (casco, 1, 'PETG', 'menta', (Y, -90), (0, 0, 150)),
    'cara': (cara, 1, 'PETG', 'menta', (Y, 90), (62, 0, 150)),
    'puente': (puente, 1, 'PETG', 'grafito', (Y, 90), (30, 0, 150)),
    'gafas': (gafas, 1, 'PETG', 'coral', (Y, -90), (92, 0, 150)),
    'antena': (antena, 1, 'TPU', 'coral', (Y, -90), (0, 0, 180)),
}
GIRA = {'horquilla', 'oreja_izquierda', 'oreja_derecha', 'casquillo', 'casco', 'cara', 'puente', 'gafas', 'antena'}
BASCULA = {'casco', 'cara', 'puente', 'gafas', 'antena'}
DENSIDAD = {'PETG': 1.27e-3, 'TPU': 1.21e-3}  # g/mm3


def copias(nombre, pieza):
    """Todas las apariciones de una pieza en el robot montado."""
    n = PIEZAS[nombre][1]
    if n == 1:
        return [pieza]
    if n == 2:
        return [pieza, pieza.rotate((0, 0, 0), (0, 0, 1), 180)]
    return [pieza, pieza.mirror('XZ'), pieza.mirror('YZ'), pieza.rotate((0, 0, 0), (0, 0, 1), 180)]


def cilindro_y(radio, y0, y1, x, z):
    return cil(radio, *sorted((y0, y1)), 'y', (x, z))


def componentes():
    """Cada cosa que se compra, en su sitio: trozos de colores, peso y con qué parte se mueve."""
    lista = []

    def poner(tipo, partes, gramos, lejos, zona='cuerpo'):
        lista.append(dict(tipo=tipo, partes=[(s.val(), c) for s, c in partes], gramos=gramos, lejos=lejos, zona=zona))

    # Motores N20: reductora, motor, bornes y eje en D.
    for sx, sy in ESQUINAS:
        x, z = sx * X_EJE, R_RUEDA
        y = lambda a, b: sorted((sy * a, sy * b))
        reductora = caja(x - 6, x + 6, *y(38.1, 47.6), z - 5, z + 5)
        lata = cilindro_y(6, sy * 24, sy * 38.1, x, z).intersect(caja(x - 6, x + 6, *y(20, 40), z - 5, z + 5))
        tapa_motor = cilindro_y(5.6, sy * 22.6, sy * 24, x, z).intersect(caja(x - 6, x + 6, *y(20, 40), z - 4.6, z + 4.6))
        bornes = caja(x - 4, x - 3.2, *y(21, 22.6), z - 1, z + 1).union(caja(x + 3.2, x + 4, *y(21, 22.6), z - 1, z + 1))
        plano = caja(x - 5, x + 1, -90, 90, 0, 90) if sx > 0 else caja(x - 1, x + 5, -90, 90, 0, 90)
        eje = cilindro_y(1.5, sy * 47.6, sy * 57.6, x, z).intersect(plano)
        poner('motor', [(reductora, '#c9a227'), (lata, '#b9bec6'), (tapa_motor, '#efe9da'), (bornes, '#c0773a'), (eje, '#7d838c')],
              10, (0, sy * 14, 14))

    # Portapilas y dos celdas 18650.
    a, b, h = PILAS
    z0 = BAJO + PARED
    porta = caja(-a / 2, a / 2, -b / 2, b / 2, z0, z0 + 2)
    for d in LADOS:
        porta = porta.union(caja(*sorted((d * (a / 2 - 4), d * a / 2)), -b / 2, b / 2, z0, z0 + h - 3))
        porta = porta.union(caja(-a / 2, a / 2, *sorted((d * (b / 2 - 1), d * b / 2)), z0, z0 + 9))
    poner('portapilas', [(porta, '#24272d')], 20, (0, 0, 24))
    for d in LADOS:
        en = (d * 9.6, z0 + 2 + 9.25)
        celda = cil(9.25, -35, 34, 'x', en).cut(caja(-99, -a / 2 + 4, -99, 99, 0, 99))
        borne = cil(3, 34, 35, 'x', en)
        poner('celda', [(celda, '#2e8b57'), (borne, '#b9bec6')], 47, (0, 0, 40))

    # Servos SG90 y sus brazos.
    s = SERVO
    cuerpo = (caja(-s['largo'] / 2, s['largo'] / 2, -s['ancho'] / 2, s['ancho'] / 2, -s['alto'], 0)
              .union(caja(-s['orejas'] / 2, s['orejas'] / 2, -6, 6, -s['apoyo'] - 2.5, -s['apoyo']))
              .translate((s['eje'], 0, 0)).union(cil(5.9, -1, 4)))
    eje = cil(2.4, 4, 7.2)
    de_pie = lambda p: p.translate((CUELLO, 0, TECHO - PARED))
    tumbado = lambda p: (p.rotate((0, 0, 0), (0, 1, 0), -90).rotate((0, 0, 0), (0, 0, 1), -90)
                         .translate((CUELLO, CAB_Y / 2 - PARED, EJE_CABEZA)))
    poner('servo', [(de_pie(cuerpo), '#2f6fd0'), (de_pie(eje), '#efe9da')], 9, (0, 0, 62))
    poner('servo', [(tumbado(cuerpo), '#2f6fd0'), (tumbado(eje), '#efe9da')], 9, (0, 46, 150), 'cabeza')
    top = TECHO - PARED + 7.2
    brazo = (cil(3.4, top - 3.2, 76.6, en=(CUELLO, 0))
             .union(redondeada(5.5, 32, 76.6, 78.2, 2.6).translate((CUELLO, 0, 0)))
             .cut(cil(2.45, top - 5, top + 0.1, en=(CUELLO, 0))))
    poner('brazo', [(brazo, '#f4f4f0')], 0.5, (0, 0, 98), 'cuello')
    y0 = CAB_Y / 2 - PARED + 7.2
    brazo = (cilindro_y(3.4, y0 - 3.2, 58.2, CUELLO, EJE_CABEZA)
             .union(caja(CUELLO - 2.75, CUELLO + 2.75, 56.6, 58.2, EJE_CABEZA - 16, EJE_CABEZA))
             .cut(cilindro_y(2.45, y0 - 5, y0 + 0.1, CUELLO, EJE_CABEZA)))
    poner('brazo', [(brazo, '#f4f4f0')], 0.5, (0, 20, 112), 'cuello')

    # Pantallas redondas, con la pestaña del conector hacia abajo.
    for sy in LADOS:
        ojo = (sy * OJO_Y, OJO_Z)
        vidrio = cil(PANTALLA['vidrio'] / 2, CAB_UNION - 0.2, CAB_UNION + 1.4, 'x', ojo)
        abajo = OJO_Z - (PANTALLA['largo'] - PANTALLA['placa'] / 2)
        placa = cil(PANTALLA['placa'] / 2, CAB_UNION - 1.8, CAB_UNION - 0.2, 'x', ojo)
        placa = placa.union(caja(CAB_UNION - 1.8, CAB_UNION - 0.2, sy * OJO_Y - 8, sy * OJO_Y + 8, abajo, OJO_Z - 14))
        conector = caja(CAB_UNION - 5, CAB_UNION - 1.8, sy * OJO_Y - 6, sy * OJO_Y + 6, abajo + 1, abajo + 6)
        poner('pantalla', [(vidrio, '#14171c'), (placa, '#2463a8'), (conector, '#efe9da')], 8, (46, 0, 150), 'cabeza')

    # XIAO ESP32S3 Sense: placa base, placa de expansión y cámara (21 x 17,8 x 15).
    z = XIAO_Z
    base = caja(20.8, 22, -8.9, 8.9, z, z + 21)
    chapa = caja(19.4, 20.8, -6, 6, z + 4, z + 17)
    usb = caja(20.8, 24, -4.5, 4.5, z + 21, z + 22.4)
    union = caja(22, 24, -5, 5, z + 9, z + 13)
    ampliacion = caja(24, 25.2, -8.9, 8.9, z + 1, z + 17)
    camara = caja(25.2, CAB_UNION - 0.2, -4.25, 4.25, EJE_CABEZA - 22.25, EJE_CABEZA - 13.75)
    lente = cil(3.8, CAB_UNION - 0.2, CAB_UNION + 3.8, 'x', (0, EJE_CABEZA - 18))
    poner('xiao', [(base, '#1d5c43'), (chapa, '#b9bec6'), (usb, '#9aa1ab'), (union, '#24272d'), (ampliacion, '#1d5c43'),
                   (camara, '#24272d'), (lente, '#3d4654')], 7, (20, 0, 150), 'cabeza')

    # Sensor de distancia: placa, chip y la fila de pines.
    atras = TOF_FRENTE - 1.6 - 1.02
    pcb = caja(atras, TOF_FRENTE - 1.6, -8.9, 8.9, TOF_Z, TOF_Z + 12.7)
    for sy in LADOS:
        pcb = pcb.cut(cil(1.09, atras - 1, TOF_FRENTE, 'x', (sy * TOF_AGUJEROS[0], TOF_AGUJEROS[1])))
    chip = caja(TOF_FRENTE - 1.6, TOF_FRENTE, -1.5, 1.5, TOF_OJO - 3.2, TOF_OJO + 3.2)
    pines = caja(atras - 0.4, atras, -8.3, 7, TOF_Z + 0.6, TOF_Z + 2)
    poner('tof', [(pcb, '#1f6b3f'), (chip, '#14171c'), (pines, '#d9b23c')], 1, (30, 0, 172), 'cabeza')

    # Placas del cuerpo, sobre la bandeja.
    z = 50.4

    def placa(tipo, color):
        x, y, a, b = PLACAS[tipo]
        return (caja(x - a / 2, x + a / 2, y - b / 2, y + b / 2, z, z + 1.2), color), x, y

    encima = lambda x0, x1, y0, y1, alto: caja(x0, x1, y0, y1, z + 1.2, z + 1.2 + alto)
    p, x, y = placa('esp32', '#2b3140')
    poner('esp32', [p, (encima(x - 2, x + 6, y - 4, y + 4, 1.2), '#14171c'),
                    (encima(x - 13, x - 6, y - 4.5, y + 4.5, 3.2), '#b9bec6'),
                    (encima(x - 5, x + 11, y - 8.8, y - 7.2, 0.6), '#d9b23c'),
                    (encima(x - 5, x + 11, y + 7.2, y + 8.8, 0.6), '#d9b23c')], 4, (0, 0, 60))
    p, x, y = placa('amplificador', '#2463a8')
    poner('amplificador', [p, (encima(x - 2, x + 2, y - 2, y + 2, 1), '#14171c'),
                           (encima(x - 3.6, x + 3.6, y + 2.5, y + 8.5, 6), '#2f9e5b')], 3, (0, 0, 60))
    p, x, y = placa('drv', '#7a3b92')
    poner('drv', [p, (encima(x - 2.5, x + 2.5, y - 2.5, y + 2.5, 1.2), '#14171c'),
                  (encima(x - 8.5, x + 8.5, y - 7.6, y - 6, 2.5), '#d9b23c'),
                  (encima(x - 8.5, x + 8.5, y + 6, y + 7.6, 2.5), '#d9b23c')], 3, (0, 0, 60))
    p, x, y = placa('regulador', '#1e6b45')
    poner('regulador', [p, (encima(x - 4, x + 4, y - 4, y + 4, 6), '#4b515b'),
                        (cil(2.8, z + 1.2, z + 8.8, en=(x - 4, y + 7)), '#b9bec6'),
                        (cil(2.8, z + 1.2, z + 8.8, en=(x + 4, y - 7)), '#b9bec6')], 6, (0, 0, 60))
    x, y, a, b = PLACAS['fusible']
    tubo = cilindro_y(a / 2, y - b / 2 + 3, y + b / 2 - 3, x, z + a / 2)
    puntas = cilindro_y(a / 2 - 1, y - b / 2, y - b / 2 + 3, x, z + a / 2).union(cilindro_y(a / 2 - 1, y + b / 2 - 3, y + b / 2, x, z + a / 2))
    poner('fusible', [(tubo, '#3a3f4a'), (puntas, '#e07a2f')], 6, (0, 0, 60))

    # Altavoz bajo la rejilla e interruptor detrás.
    techo = TECHO - PARED
    bafle = caja(-55, -35, -20, 20, techo - 5, techo).cut(cil(8, techo - 2, techo + 1, en=(-45, 0)))
    iman = cil(7.5, techo - 7.6, techo - 5, en=(-45, 0))
    cono_altavoz = cil(7.9, techo - 2, techo - 1.4, en=(-45, 0))
    poner('altavoz', [(bafle, '#24272d'), (iman, '#b9bec6'), (cono_altavoz, '#6b7280')], 15, (0, 0, 70))
    marco = caja(-76.8, -75, -7.5, 7.5, 48.75, 59.25)
    cuerpo_int = caja(-75, -64, -6.7, 6.7, 49.65, 58.35)
    tecla = caja(-78.4, -76.8, -5, 5, 50.5, 57.5)
    patas = caja(-64, -59, -4, -2, 53, 55).union(caja(-64, -59, 2, 4, 53, 55))
    poner('interruptor', [(marco, '#24272d'), (cuerpo_int, '#3a3f4a'), (tecla, '#d1342f'), (patas, '#b9bec6')], 3, (-48, 0, 0))
    return lista


def entero(comp):
    """El componente como un solo sólido, para medir choques y pesos."""
    s = comp['partes'][0][0]
    return s.fuse(*[p for p, _ in comp['partes'][1:]]) if len(comp['partes']) > 1 else s


def peso(nombre, pieza):
    """Gramos impresos: tres paredes de 0,45 mm y relleno del 15 %; las gomas, dos y 10 %."""
    s = pieza.val()
    paredes, relleno = (0.9, 0.10) if PIEZAS[nombre][2] == 'TPU' else (1.35, 0.15)
    volumen = s.Volume()
    corteza = min(volumen, s.Area() * paredes * 0.95)
    return (corteza + (volumen - corteza) * relleno) * DENSIDAD[PIEZAS[nombre][2]]


def para_imprimir(nombre, pieza):
    giro = PIEZAS[nombre][4]
    if giro:
        pieza = pieza.rotate((0, 0, 0), *giro)
    b = pieza.val().BoundingBox()
    return pieza.translate((-(b.xmin + b.xmax) / 2, -(b.ymin + b.ymax) / 2, -b.zmin))


def construir(nombre):
    return nombre, PIEZAS[nombre][0]().val()


def malla(solido, tolerancia=0.12, angulo=0.25):
    v, t = solido.tessellate(tolerancia, angulo)
    return np.array([p.toTuple() for p in v]), np.array(t)


# --- Comprobaciones ------------------------------------------------------------------

def voladizos(solido):
    """Superficie (mm2) que mira hacia abajo más de lo que aguanta sin soportes, lejos de la cama."""
    v, t = malla(solido)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    n = np.cross(b - a, c - a)
    area = np.linalg.norm(n, axis=1) / 2
    nz = n[:, 2] / np.maximum(2 * area, 1e-12)
    alto = np.minimum(np.minimum(a[:, 2], b[:, 2]), c[:, 2])
    return float(area[(nz < -math.sin(math.radians(50))) & (alto > 0.3)].sum())


def comprobar_pieza(datos):
    nombre, s = datos
    p = para_imprimir(nombre, cq.Workplane(obj=s)).val()
    cq.exporters.export(cq.Workplane(obj=p), str(AQUI / 'stl' / f'{nombre}.stl'), tolerance=0.03, angularTolerance=0.12)
    b = p.BoundingBox()
    return nombre, dict(solidos=len(s.Solids()), valida=s.isValid(), mide=[round(q, 1) for q in (b.xlen, b.ylen, b.zlen)],
                        gramos=round(float(peso(nombre, cq.Workplane(obj=s))), 1), voladizo=round(voladizos(p)))


def choque(par):
    (na, a), (nb, b) = par
    v = a.intersect(b).Volume()
    return (na, nb, round(v, 1)) if v > 0.5 else None


def pares(grupo_a, grupo_b=None):
    lista = []
    for i, (na, a) in enumerate(grupo_a):
        for nb, b in (grupo_a[i + 1:] if grupo_b is None else grupo_b):
            p, q = a.BoundingBox(), b.BoundingBox()
            if all(getattr(p, e + 'min') < getattr(q, e + 'max') and getattr(q, e + 'min') < getattr(p, e + 'max') for e in 'xyz'):
                lista.append(((na, a), (nb, b)))
    return lista


def vuelco(puntos, cdm):
    """Ángulo (grados) desde el que ya no vuelve solo, y cuánto hay que levantar su centro (mm)."""
    v = puntos[ConvexHull(puntos).vertices] - cdm
    angulos = np.radians(np.arange(0, 180, 0.1))
    altura = np.array([(-(v @ np.array([math.sin(a), math.cos(a)]))).max() for a in angulos])
    i = next(i for i in range(1, len(altura) - 1) if altura[i + 1] < altura[i])
    return round(math.degrees(angulos[i])), round(float(altura[i] - altura[0]), 1)


def estabilidad(montado, compras):
    masas, centros, puntos = [], [], []
    for nombre, s in montado:
        masas.append(peso(nombre, cq.Workplane(obj=s)))
        centros.append(s.Center().toTuple())
        if nombre != 'antena':  # es blanda: no sostiene nada
            puntos.append(malla(s, 0.5, 0.5)[0])
    for comp, solido in compras:
        masas.append(comp['gramos'])
        centros.append(solido.Center().toTuple())
    # Tornillos y cables: no se dibujan, pero pesan.
    masas.append(60)
    centros.append((0, 0, 46))
    m, puntos = np.array(masas), np.vstack(puntos)
    cdm = (np.array(centros) * m[:, None]).sum(0) / m.sum()
    r = dict(peso=round(float(m.sum())), centro=[round(float(q), 1) for q in cdm])
    for nombre, eje, signo in (('de lado', 1, 1), ('hacia delante', 0, 1), ('hacia atrás', 0, -1)):
        r[nombre] = vuelco(puntos[:, [eje, 2]] * [signo, 1], cdm[[eje, 2]] * [signo, 1])
    return r


def pieza_de_prueba(p):
    """Recortes de las piezas de verdad, para probar los encajes sin gastar mucho."""
    motor = p['chasis'].intersect(caja(34, 66, 22, 60, 29, 45))
    ojo = para_imprimir('cara', p['cara'].intersect(caja(CAB_UNION - 0.01, 40, 2, 44, OJO_Z - 21, OJO_Z + 21)))
    servo = para_imprimir('tapa', p['tapa'].intersect(caja(-9, 32, -13, 13, 64, 80)))
    buje = para_imprimir('llanta', p['llanta'].intersect(cil(10, 40, 62, 'y', (X_EJE, R_RUEDA))))
    cuna = para_imprimir('cara', p['cara'].intersect(caja(19, 40, -12, 12, XIAO_Z - 2, XIAO_Z + 14)))
    frente = para_imprimir('cara', p['cara'].intersect(caja(CAB_UNION - 3, 40, -11, 11, 130, 148)))
    juntas = []
    for pieza, (x, y) in ((motor, (0, 0)), (ojo, (45, 0)), (servo, (0, 38)), (buje, (40, 42)), (cuna, (76, 38)), (frente, (82, 0))):
        b = pieza.val().BoundingBox()
        juntas.append(pieza.translate((x - (b.xmin + b.xmax) / 2, y - (b.ymin + b.ymax) / 2, -b.zmin)).val())
    return cq.Workplane(obj=cq.Compound.makeCompound(juntas))


def datos_visor(piezas, compras):
    """Mallas ligeras: enteros de 16 bits en centésimas de mm, en base64."""
    def empaquetar(s):
        v, t = malla(s, 0.1, 0.2)
        return dict(v=base64.b64encode(np.round(v * 100).astype('<i2').tobytes()).decode(),
                    t=base64.b64encode(t.astype('<u2').tobytes()).decode())
    lista = []
    for nombre, (_, n, material, color, _, lejos) in PIEZAS.items():
        lista.append(dict(nombre=nombre, n=n, material=material, color=color, lejos=lejos, gira=nombre in GIRA,
                          bascula=nombre in BASCULA, **empaquetar(piezas[nombre].val())))
    for comp in compras:
        colores = {}
        for solido, color in comp['partes']:
            colores.setdefault(color, []).append(solido)
        for color, solidos in colores.items():
            lista.append(dict(nombre=comp['tipo'], n=1, compra=True, color=color, lejos=comp['lejos'],
                              gira=comp['zona'] != 'cuerpo', bascula=comp['zona'] == 'cabeza',
                              **empaquetar(cq.Compound.makeCompound(solidos))))
    return lista


def catalogo(compras):
    return [dict(id=t, nombre=n, para=p, medidas=m, donde=d, uds=sum(c['tipo'] == t for c in compras))
            for t, (n, p, m, d) in CATALOGO.items()]


def main():
    (AQUI / 'stl').mkdir(exist_ok=True)
    with ProcessPoolExecutor() as proc:
        piezas = {n: cq.Workplane(obj=s) for n, s in proc.map(construir, PIEZAS)}
        compras = componentes()
        informe = dict(proc.map(comprobar_pieza, [(n, p.val()) for n, p in piezas.items()]))
        montado = [(n, c.val()) for n, p in piezas.items() for c in copias(n, p)]
        compras = [(comp, entero(comp)) for comp in compras]
        comprado = [(f"{comp['tipo']} {i}", s) for i, (comp, s) in enumerate(compras)]
        zona = {f"{comp['tipo']} {i}": comp['zona'] for i, (comp, _) in enumerate(compras)}
        revisar = pares(montado + comprado)
        # La cabeza se mueve: se prueba en los extremos contra todo lo que no se mueve con ella.
        en_cabeza = {n for n, z in zona.items() if z == 'cabeza'}
        en_cuello = {n for n, z in zona.items() if z == 'cuello'}
        bascula = [(n, s) for n, s in montado + comprado if n in BASCULA | en_cabeza]
        gira = [(n, s) for n, s in montado + comprado if n in GIRA | en_cabeza | en_cuello]
        quieto = [(n, s) for n, s in montado + comprado if n not in GIRA | en_cabeza | en_cuello]
        cuello = [x for x in montado + comprado if x[0] in {'horquilla', 'tapa'} | en_cuello]
        eje = cq.Vector(CUELLO, 0, EJE_CABEZA)
        for g in (-LEVANTA, AGACHA):
            movidas = [(f'{n} a {g} grados', s.rotate(eje, eje + cq.Vector(0, 1, 0), g)) for n, s in bascula]
            revisar += pares(movidas, cuello)
        for g in (GIRO / 2, GIRO):
            movidas = [(f'{n} girada {g}', s.rotate(cq.Vector(CUELLO, 0, 0), cq.Vector(CUELLO, 0, 1), g)) for n, s in gira]
            revisar += pares(movidas, quieto)
        # El sensor mira 60 × 60 grados: nada de la cabeza puede meterse en medio.
        vista = piramide(TOF_FRENTE, 80, (1.0, 2.5), 30, TOF_OJO).val()
        revisar += pares([('vista del sensor', vista)], [(n, s) for n, s in montado if n in BASCULA])
        choques = [c for c in proc.map(choque, revisar, chunksize=4) if c]
    firme = estabilidad(montado, compras)

    fallos = []
    print(f'{"pieza":18}{"uds":>4}  {"mide":22}{"g/ud":>6}{"voladizo mm2":>14}')
    for n, i in informe.items():
        print(f'{n:18}{PIEZAS[n][1]:>4}  {str(i["mide"]):22}{i["gramos"]:>6}{i["voladizo"]:>14}')
        if max(i['mide']) > CAMA - 4:
            fallos.append(f'{n} no cabe')
        if i['solidos'] != 1 or not i['valida']:
            fallos.append(f'{n}: {i["solidos"]} cuerpos, válida={i["valida"]}')
    impreso = {m: round(sum(i['gramos'] * PIEZAS[n][1] for n, i in informe.items() if PIEZAS[n][2] == m)) for m in DENSIDAD}
    print('filamento:', impreso)
    print('estabilidad:', firme)
    print(f'choques ({len(revisar)} parejas miradas):', choques or 'ninguno')
    fallos += [f'choque {a} / {b}: {v} mm3' for a, b, v in choques]

    prueba = pieza_de_prueba(piezas)
    cq.exporters.export(prueba, str(AQUI / 'stl' / 'prueba_encajes.stl'), tolerance=0.03, angularTolerance=0.12)
    conjunto = cq.Compound.makeCompound([s for _, s in montado])
    cq.exporters.export(cq.Workplane(obj=conjunto), str(AQUI / 'tester.step'))
    datos = dict(piezas=datos_visor(piezas, [c for c, _ in compras]), componentes=catalogo([c for c, _ in compras]), informe=informe, estabilidad=firme, filamento=impreso,
                 limites=[AGACHA, LEVANTA, GIRO], cuello=CUELLO, eje=EJE_CABEZA, ojo=[OJO_Y, OJO_Z, CAB_UNION + 1.5, PANTALLA['visible'] / 2])
    (AQUI / 'visor-datos.js').write_text('window.CUERPO = ' + json.dumps(datos, ensure_ascii=False) + ';\n', encoding='utf-8')
    print('FALLOS:' if fallos else 'Todo encaja.', *fallos, sep='\n  ')
    return bool(fallos)


if __name__ == '__main__':
    sys.exit(main())
