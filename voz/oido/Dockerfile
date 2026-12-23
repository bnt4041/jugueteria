FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir faster-whisper==1.0.3 fastapi==0.115.0 "uvicorn[standard]==0.30.6" requests==2.32.3
COPY app.py .
