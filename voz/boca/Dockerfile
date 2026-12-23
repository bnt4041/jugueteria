FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir piper-tts==1.8.0 fastapi==0.115.0 "uvicorn[standard]==0.30.6"
RUN python -m piper.download_voices es_ES-sharvard-medium --download-dir /voices
COPY app.py .
