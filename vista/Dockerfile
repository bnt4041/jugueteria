FROM python:3.11-slim
WORKDIR /vista
RUN pip install --no-cache-dir opencv-python-headless==4.10.0.84 numpy==1.26.4 onnxruntime==1.19.2 fastapi==0.115.0 "uvicorn[standard]==0.30.6"
# Buscar caras (MIT), reconocerlas (Apache 2.0) y comparar objetos (DINOv2, Apache 2.0).
ADD https://github.com/opencv/opencv_zoo/raw/refs/heads/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx modelos/caras.onnx
ADD https://github.com/opencv/opencv_zoo/raw/refs/heads/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx modelos/rostros.onnx
ADD https://huggingface.co/onnx-community/dinov2-small-ONNX/resolve/main/onnx/model.onnx modelos/cosas.onnx
COPY app.py .
