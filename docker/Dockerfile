FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Cài đặt Tesseract OCR (tiếng Việt + tiếng Anh) và thư viện hệ thống cho FAISS / pypdfium2
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-vie \
    tesseract-ocr-eng \
    libgomp1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Cài đặt thư viện Python trước để tận dụng Docker layer cache
COPY src/tvuchat-backend/requirements.txt /app/tvuchat-backend/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/tvuchat-backend/requirements.txt

# Sao chép mã nguồn Backend (kèm PDF & chỉ mục FAISS) và giao diện Frontend tĩnh
COPY src/tvuchat-backend /app/tvuchat-backend
COPY src/tvuchat-frontend /app/tvuchat-frontend

WORKDIR /app/tvuchat-backend

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
