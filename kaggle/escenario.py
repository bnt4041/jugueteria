# %% [markdown]
# # De un vídeo de una habitación a un escenario de La Juguetería
# 1. Graba la habitación despacio, sin personas ni fotos familiares, sujetando el móvil siempre a la misma altura.
# 2. Añade el vídeo como entrada del cuaderno (**Add Input → Upload**), en privado.
# 3. Activa **GPU T4** e **Internet**, pon tu altura abajo y pulsa **Run All**.
# 4. Descarga `escenario.json` e impórtalo en el Aula.
#
# Sin vídeo, hace una prueba con las imágenes de ejemplo del modelo.

# %% Ajustes
ALTURA_MOVIL = 1.40  # metros a los que sujetabas el móvil al grabar: de aquí sale la escala
NOMBRE = 'Mi habitación'
FOTOGRAMAS = 48

# %% Instalar Depth Anything 3 (licencia Apache 2.0 en su modelo base)
import glob, json, math, os, subprocess, sys, types

REPO = '/tmp/depth-anything-3'


def instalar():
    """Sin instalar el paquete (no admite el Python de Kaggle): se carga su código y lo poco que le falta."""
    if not os.path.exists(REPO):
        subprocess.run(['git', 'clone', '--depth', '1', 'https://github.com/ByteDance-Seed/Depth-Anything-3', REPO], check=True)
    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'einops', 'omegaconf', 'evo', 'e3nn', 'addict'], check=True)
    sys.path.insert(0, f'{REPO}/src')
    # Al importar carga todo lo de exportar (vídeo, COLMAP…), que aquí no se usa: se deja un hueco en su sitio.
    hueco = types.ModuleType('depth_anything_3.utils.export')
    hueco.export = lambda *a, **k: None
    sys.modules[hueco.__name__] = hueco


if __name__ == '__main__' and os.path.isdir('/kaggle'):
    instalar()

# %% Del vídeo a fotogramas: de cada tramo, el más nítido
import cv2
import numpy as np

VIDEOS = ('.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm', '.3gp')
FOTOS = ('.jpg', '.jpeg', '.png')


def encoger(imagen, lado=1008):
    escala = min(1.0, lado / max(imagen.shape[:2]))
    return cv2.resize(imagen, None, fx=escala, fy=escala, interpolation=cv2.INTER_AREA) if escala < 1 else imagen


def fotogramas(video, cuantos=FOTOGRAMAS):
    captura = cv2.VideoCapture(video)
    total = max(1, int(captura.get(cv2.CAP_PROP_FRAME_COUNT)))
    mejores = {}
    i = 0
    while True:
        bien, imagen = captura.read()
        if not bien:
            break
        tramo = min(cuantos - 1, i * cuantos // total)
        gris = cv2.cvtColor(encoger(imagen, 320), cv2.COLOR_BGR2GRAY)
        nitidez = cv2.Laplacian(gris, cv2.CV_64F).var()
        if nitidez > mejores.get(tramo, (-1, None))[0]:
            mejores[tramo] = (nitidez, cv2.cvtColor(encoger(imagen), cv2.COLOR_BGR2RGB))
        i += 1
    return [mejores[t][1] for t in sorted(mejores)]


def entrada():
    todo = sorted(glob.glob('/kaggle/input/**/*', recursive=True))
    videos = [f for f in todo if f.lower().endswith(VIDEOS)]
    if videos:
        print('Vídeo:', videos[0])
        return fotogramas(videos[0])
    fotos = [f for f in todo if f.lower().endswith(FOTOS)]
    if not fotos:
        print('AVISO: no hay vídeo ni fotos. Pruebo con las imágenes de ejemplo; el plano no será tu habitación.')
        fotos = sorted(f for f in glob.glob(f'{REPO}/assets/examples/SOH/*') if f.lower().endswith(FOTOS))
    fotos = fotos[::max(1, len(fotos) // FOTOGRAMAS)]
    return [cv2.cvtColor(encoger(cv2.imread(f)), cv2.COLOR_BGR2RGB) for f in fotos]


# %% Reconstrucción: profundidad y posición de la cámara en cada fotograma
def reconstruir(imagenes):
    import torch
    from depth_anything_3.api import DepthAnything3
    # La T4 solo emula bfloat16 y así la atención pide memoria al cuadrado (53 GB con 48 fotogramas).
    if torch.cuda.get_device_capability()[0] < 8:
        torch.cuda.is_bf16_supported = lambda *a, **k: False
    modelo = DepthAnything3.from_pretrained('depth-anything/DA3-BASE').to('cuda')
    return modelo.inference(imagenes, ref_view_strategy='middle', process_res=504)


def puntos_del_mundo(profundidad, confianza, intrinsecas, extrinsecas, imagenes, paso=4):
    """Cada píxel, llevado al mundo. Las extrínsecas van de mundo a cámara (convención OpenCV)."""
    _, alto, ancho = profundidad.shape
    v, u = np.mgrid[0:alto:paso, 0:ancho:paso]
    pixeles = np.stack([u, v, np.ones_like(u)], -1).astype(np.float64)
    umbral = None if confianza is None else np.percentile(confianza, 30)
    puntos, colores, camaras, abajo = [], [], [], []
    for i in range(len(profundidad)):
        d = profundidad[i][v, u]
        vale = np.isfinite(d) & (d > 0)
        if umbral is not None:
            vale &= confianza[i][v, u] >= umbral
        r, t = extrinsecas[i][:3, :3].astype(np.float64), extrinsecas[i][:3, 3].astype(np.float64)
        en_camara = (pixeles @ np.linalg.inv(intrinsecas[i]).T) * d[..., None]
        puntos.append((en_camara[vale] - t) @ r)
        colores.append(imagenes[i][v, u][vale])
        camaras.append(-r.T @ t)
        abajo.append(r.T @ np.array([0.0, 1.0, 0.0]))
    return np.concatenate(puntos), np.concatenate(colores), np.array(camaras), np.array(abajo)


# %% El suelo: el plano más grande que no tiene casi nada debajo
def buscar_suelo(puntos, camaras, abajo, semilla=1):
    azar = np.random.default_rng(semilla)
    arriba = -abajo.mean(0)
    arriba /= np.linalg.norm(arriba)
    muestra = puntos[azar.choice(len(puntos), min(len(puntos), 30000), replace=False)]
    alturas = muestra @ arriba
    tolerancia = 0.012 * np.median(np.linalg.norm(muestra - camaras.mean(0), axis=1))
    bajos = muestra[alturas < np.percentile(alturas, 50)]
    mejor, apoyos = None, 0
    for _ in range(800):
        a, b, c = bajos[azar.choice(len(bajos), 3, replace=False)]
        n = np.cross(b - a, c - a)
        largo = np.linalg.norm(n)
        if largo < 1e-9:
            continue
        n /= largo
        if n @ arriba < 0:
            n = -n
        if n @ arriba < math.cos(math.radians(40)):
            continue
        cerca = np.abs((bajos - a) @ n) < tolerancia
        if cerca.sum() > apoyos and np.mean((muestra - a) @ n < -3 * tolerancia) < 0.06:
            mejor, apoyos = cerca, cerca.sum()
    if mejor is None:
        raise RuntimeError('No encuentro el suelo: graba apuntando un poco hacia abajo.')
    llano = bajos[mejor]
    centro = llano.mean(0)
    n = np.linalg.svd(llano - centro, full_matrices=False)[2][2]
    return (n if n @ arriba > 0 else -n), centro


def poner_en_pie(puntos, camaras, normal, origen, altura_movil):
    """Coordenadas con el suelo en z = 0, en metros y con las paredes rectas."""
    x = np.cross(normal, [1.0, 0, 0] if abs(normal[0]) < 0.9 else [0, 1.0, 0])
    x /= np.linalg.norm(x)
    base = np.stack([x, np.cross(normal, x), normal], 1)
    p, c = (puntos - origen) @ base, (camaras - origen) @ base
    altura = np.median(c[:, 2])
    if altura <= 0:
        raise RuntimeError('La cámara sale por debajo del suelo: el suelo no se ha encontrado bien.')
    escala = altura_movil / altura
    p, c = p * escala, c * escala
    # Las paredes dan picos al proyectar en x y en y: el giro bueno es el que más los junta.
    altos = p[(p[:, 2] > 0.2) & (p[:, 2] < 2.2), :2]
    altos = altos[::max(1, len(altos) // 20000)]

    def nitidez(a):
        r = altos @ np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
        return sum((np.histogram(r[:, k], bins=np.arange(r[:, k].min(), r[:, k].max() + 0.1, 0.05))[0].astype(float) ** 2).sum() for k in (0, 1))

    giro = max(np.radians(np.arange(0, 90, 0.5)), key=nitidez)
    r = np.array([[math.cos(giro), -math.sin(giro)], [math.sin(giro), math.cos(giro)]])
    p[:, :2], c[:, :2] = p[:, :2] @ r, c[:, :2] @ r
    return p, c


# %% Del montón de puntos a cajas sobre un suelo
CELDA = 0.05


def redondo(x):
    return round(float(x), 3)


def plano(puntos, colores, nombre=NOMBRE):
    dentro = puntos[(puntos[:, 2] > -0.1) & (puntos[:, 2] < 2.5), :2]
    minimo, maximo = np.percentile(dentro, 0.5, axis=0), np.percentile(dentro, 99.5, axis=0)
    medio = (minimo + maximo) / 2
    ancho, fondo = np.clip(maximo - minimo, 1.0, 12.0)
    xy = puntos[:, :2] - medio
    cols, filas = int(math.ceil(ancho / CELDA)), int(math.ceil(fondo / CELDA))
    i = np.floor((xy[:, 0] + ancho / 2) / CELDA).astype(int)
    j = np.floor((xy[:, 1] + fondo / 2) / CELDA).astype(int)
    en = (i >= 0) & (i < cols) & (j >= 0) & (j < filas)

    estorba = en & (puntos[:, 2] > 0.05) & (puntos[:, 2] < 0.9)
    cuenta = np.zeros((filas, cols))
    np.add.at(cuenta, (j[estorba], i[estorba]), 1)
    ocupado = (cuenta >= max(4, np.percentile(cuenta[cuenta > 0], 25) if estorba.any() else 4)).astype(np.uint8)
    # Las paredes ya las pone el simulador: fuera lo que está pegado al borde y llega alto.
    altas = np.zeros((filas, cols), np.uint8)
    sube = en & (puntos[:, 2] > 1.3)
    altas[j[sube], i[sube]] = 1
    borde = np.zeros((filas, cols), np.uint8)
    n = int(0.3 / CELDA)
    borde[:n], borde[-n:], borde[:, :n], borde[:, -n:] = 1, 1, 1, 1
    ocupado[(cv2.dilate(altas, np.ones((3, 3), np.uint8)) & borde) > 0] = 0
    ocupado[:2], ocupado[-2:], ocupado[:, :2], ocupado[:, -2:] = 0, 0, 0, 0
    ocupado = cv2.morphologyEx(ocupado, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))

    total, etiquetas = cv2.connectedComponents(ocupado, connectivity=8)
    cajas = []

    def encajar(celdas, hondo=0):
        if len(celdas) < 6:
            return
        esquinas = np.concatenate([celdas + d for d in ((0, 0), (0, 1), (1, 0), (1, 1))]).astype(np.float32)
        caja = cv2.boxPoints(cv2.minAreaRect(esquinas))
        a, b = caja[1] - caja[0], caja[2] - caja[1]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        # Una forma en L no es una caja: se parte por el lado largo.
        if len(celdas) / max(la * lb, 1) < 0.6 and len(celdas) > 24 and hondo < 5:
            eje = (a if la > lb else b) / max(la, lb, 1e-9)
            t = celdas @ eje
            mitad = (t.min() + t.max()) / 2
            encajar(celdas[t <= mitad], hondo + 1)
            encajar(celdas[t > mitad], hondo + 1)
            return
        suyas = np.zeros((filas, cols), bool)
        suyas[celdas[:, 1], celdas[:, 0]] = True
        mios = estorba.copy()
        mios[estorba] = suyas[j[estorba], i[estorba]]
        if not mios.any():
            return
        centro = caja.mean(0) * CELDA - [ancho / 2, fondo / 2]
        r, g, bb = np.median(colores[mios], axis=0).astype(int)
        cajas.append({
            'tipo': 'caja', 'x': redondo(centro[0]), 'y': redondo(centro[1]),
            'ancho': redondo(max(la * CELDA, 0.05)), 'fondo': redondo(max(lb * CELDA, 0.05)),
            'alto': redondo(np.clip(np.percentile(puntos[mios, 2], 97), 0.05, 1.5)),
            'giro': redondo(math.atan2(a[1], a[0])), 'color': f'#{r:02x}{g:02x}{bb:02x}',
        })

    for k in range(1, total):
        fila, col = np.nonzero(etiquetas == k)
        encajar(np.stack([col, fila], 1))
    cajas = sorted(cajas, key=lambda c: -c['ancho'] * c['fondo'])[:60]

    inicio, meta = salida_y_meta(cajas, float(ancho), float(fondo))
    return {
        'jugueteria': 'escenario', 'version': 1, 'nombre': nombre,
        'ancho': redondo(ancho), 'fondo': redondo(fondo), 'cosas': cajas, 'inicio': inicio, 'meta': meta,
    }


def dibujo(cosas, ancho, fondo, escala):
    """Los muebles vistos desde arriba, con el eje y hacia arriba."""
    lienzo = np.full((int(fondo * escala), int(ancho * escala), 3), 244, np.uint8)
    for c in cosas:
        cos, sen = math.cos(c['giro']), math.sin(c['giro'])
        esquinas = []
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            dx, dy = sx * c['ancho'] / 2, sy * c['fondo'] / 2
            x, y = c['x'] + dx * cos - dy * sen, c['y'] + dx * sen + dy * cos
            esquinas.append([(x + ancho / 2) * escala, (fondo / 2 - y) * escala])
        color = tuple(int(c['color'][k:k + 2], 16) for k in (1, 3, 5))
        cv2.fillPoly(lienzo, [np.array(esquinas, np.int32)], color)
    return lienzo


def salida_y_meta(cosas, ancho, fondo):
    """Dos sitios libres y comunicados, lo más lejos posible uno del otro."""
    escala = 1 / CELDA
    libre = (dibujo(cosas, ancho, fondo, escala)[:, :, 0] == 244).astype(np.uint8)
    for c in cosas:  # por si un mueble es casi del color del suelo
        libre &= (dibujo([{**c, 'color': '#000000'}], ancho, fondo, escala)[:, :, 0] != 0).astype(np.uint8)
    hueco = cv2.distanceTransform(np.pad(libre, 1), cv2.DIST_L2, 5)[1:-1, 1:-1] * CELDA
    total, zonas = cv2.connectedComponents((hueco > 0.16).astype(np.uint8))
    if total < 2:
        return {'x': 0, 'y': 0, 'rumbo': 0}, {'x': 0.3, 'y': 0.3}
    mayor = 1 + np.argmax([(zonas == k).sum() for k in range(1, total)])
    fila, col = np.nonzero(zonas == mayor)
    x, y = (col + 0.5) * CELDA - ancho / 2, fondo / 2 - (fila + 0.5) * CELDA
    a = np.argmin(x + y)
    b = np.argmax(np.hypot(x - x[a], y - y[a]))
    return ({'x': redondo(x[a]), 'y': redondo(y[a]), 'rumbo': redondo(math.atan2(-y[a], -x[a]))},
            {'x': redondo(x[b]), 'y': redondo(y[b])})


def escenario_de(prediccion, altura_movil=ALTURA_MOVIL, nombre=NOMBRE):
    puntos, colores, camaras, abajo = puntos_del_mundo(
        prediccion.depth, getattr(prediccion, 'conf', None), prediccion.intrinsics, prediccion.extrinsics, prediccion.processed_images)
    normal, origen = buscar_suelo(puntos, camaras, abajo)
    puntos, _ = poner_en_pie(puntos, camaras, normal, origen, altura_movil)
    return plano(puntos, colores, nombre)


# %% Hacerlo
if __name__ == '__main__' and os.path.isdir('/kaggle'):
    imagenes = entrada()
    print(f'{len(imagenes)} fotogramas')
    resultado = escenario_de(reconstruir(imagenes))
    with open('/kaggle/working/escenario.json', 'w', encoding='utf-8') as f:
        json.dump(resultado, f, ensure_ascii=False, indent=1)
    vista = dibujo(resultado['cosas'], resultado['ancho'], resultado['fondo'], 120)
    cv2.imwrite('/kaggle/working/plano.png', cv2.cvtColor(vista, cv2.COLOR_RGB2BGR))
    print(f"Habitación de {resultado['ancho']} × {resultado['fondo']} m con {len(resultado['cosas'])} muebles.")
    if max(resultado['ancho'], resultado['fondo']) >= 12 or not resultado['cosas']:
        print('AVISO: esto no parece una habitación. Graba despacio, apuntando algo hacia abajo y dando la vuelta entera.')
    try:
        from IPython.display import Image, display
        display(Image('/kaggle/working/plano.png'))
    except ImportError:
        pass
