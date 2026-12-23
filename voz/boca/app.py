"""Boca de la Juguetería: texto a voz en español con Piper, en local."""
import io
import os
import wave

from fastapi import FastAPI, Response
from piper.config import SynthesisConfig
from piper.voice import PiperVoice
from pydantic import BaseModel

VOZ = os.environ.get("PIPER_VOICE", "es_ES-sharvard-medium")
CARPETA = "/voices"

voz = PiperVoice.load(f"{CARPETA}/{VOZ}.onnx", download_dir=CARPETA)
app = FastAPI(title="Boca")


class Peticion(BaseModel):
    text: str
    speaker_id: int = 0


@app.get("/health")
def health():
    return {"ok": True, "voz": VOZ}


@app.post("/synthesize")
def synthesize(peticion: Peticion):
    ajustes = SynthesisConfig(speaker_id=peticion.speaker_id)
    salida = io.BytesIO()
    with wave.open(salida, "wb") as wav:
        primero = True
        for trozo in voz.synthesize(peticion.text, syn_config=ajustes):
            if primero:
                wav.setframerate(trozo.sample_rate)
                wav.setsampwidth(trozo.sample_width)
                wav.setnchannels(trozo.sample_channels)
                primero = False
            wav.writeframes(trozo.audio_int16_bytes)
    return Response(content=salida.getvalue(), media_type="audio/wav")
