"""Vista de la Juguetería: de una foto saca los rasgos de cada cara y de lo que hay en el centro.

No guarda nada ni sabe nombres: comparar con lo que le han enseñado es cosa del servidor.
"""
import cv2
import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, HTTPException, Request

detector = cv2.FaceDetectorYN.create("modelos/caras.onnx", "", (320, 320), score_threshold=0.8)
reconocedor = cv2.FaceRecognizerSF.create("modelos/rostros.onnx", "")
cosas = ort.InferenceSession("modelos/cosas.onnx", providers=["CPUExecutionProvider"])

MEDIA = np.array([0.485, 0.456, 0.406], np.float32)
DESVIO = np.array([0.229, 0.224, 0.225], np.float32)

app = FastAPI(title="Vista")


def unidad(v):
    v = v.astype(np.float32).ravel()
    return [round(float(x), 5) for x in v / (np.linalg.norm(v) or 1)]


def rasgos_de_cosa(imagen):
    """El cuadrado central, preparado como lo espera DINOv2."""
    alto, ancho = imagen.shape[:2]
    lado = min(alto, ancho)
    y, x = (alto - lado) // 2, (ancho - lado) // 2
    centro = cv2.resize(imagen[y:y + lado, x:x + lado], (256, 256), interpolation=cv2.INTER_AREA)[16:240, 16:240]
    entrada = (cv2.cvtColor(centro, cv2.COLOR_BGR2RGB).astype(np.float32) / 255 - MEDIA) / DESVIO
    salida = cosas.run(None, {cosas.get_inputs()[0].name: entrada.transpose(2, 0, 1)[None]})[0]
    return unidad(salida[0, 0])  # el primer elemento resume la imagen entera


def caras_de(imagen):
    alto, ancho = imagen.shape[:2]
    detector.setInputSize((ancho, alto))
    _, halladas = detector.detect(imagen)
    if halladas is None:
        return []
    # De la más grande a la más pequeña: la primera es quien está delante.
    halladas = sorted(halladas, key=lambda c: -c[2] * c[3])[:6]
    return [
        {
            "caja": [round(float(c[0]) / ancho, 4), round(float(c[1]) / alto, 4), round(float(c[2]) / ancho, 4), round(float(c[3]) / alto, 4)],
            "rasgos": unidad(reconocedor.feature(reconocedor.alignCrop(imagen, c))),
        }
        for c in halladas
    ]


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/mirar")
async def mirar(request: Request):
    crudo = np.frombuffer(await request.body(), np.uint8)
    imagen = cv2.imdecode(crudo, cv2.IMREAD_COLOR) if crudo.size else None
    if imagen is None:
        raise HTTPException(status_code=400, detail="Imagen no válida")
    mayor = max(imagen.shape[:2])
    if mayor > 1280:
        imagen = cv2.resize(imagen, None, fx=1280 / mayor, fy=1280 / mayor, interpolation=cv2.INTER_AREA)
    return {"caras": caras_de(imagen), "cosa": rasgos_de_cosa(imagen)}
