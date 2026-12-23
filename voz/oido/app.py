"""Oído de la Juguetería: audio a texto en español con Whisper, en local."""
import io
import os

from fastapi import FastAPI, HTTPException, Request
from faster_whisper import WhisperModel

NOMBRE = os.environ.get("WHISPER_MODEL", "base")


def cargar() -> WhisperModel:
    try:
        return WhisperModel(NOMBRE, device="cpu", compute_type="int8", local_files_only=True)
    except Exception:  # primera vez en un equipo sin el modelo: se descarga
        return WhisperModel(NOMBRE, device="cpu", compute_type="int8")


modelo = cargar()
app = FastAPI(title="Oido")


@app.get("/health")
def health():
    return {"ok": True, "modelo": NOMBRE}


@app.post("/transcribe")
async def transcribe(request: Request):
    audio = await request.body()
    try:
        trozos, _ = modelo.transcribe(io.BytesIO(audio), language="es", vad_filter=True)
        texto = " ".join(t.text.strip() for t in trozos).strip()
    except Exception as error:
        raise HTTPException(status_code=400, detail="Audio no válido") from error
    return {"texto": texto}
