FROM node:22-bookworm-slim AS frontend

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM python:3.11-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OMP_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MALLOC_ARENA_MAX=2 \
    ANIMAL_ENABLE_LOCALIZATION=false \
    ANIMAL_MAX_IMAGE_SIDE=1024 \
    ANIMAL_MAX_IMAGE_PIXELS=8000000 \
    ANIMAL_MODEL_TYPE=onnx \
    ANIMAL_MODEL_PATH=/app/backend/models/render_classifier.onnx \
    ANIMAL_LABELS_PATH=/app/backend/models/labels.json

COPY backend/requirements.txt backend/requirements-render.txt ./backend/
RUN pip install --no-cache-dir -r backend/requirements-render.txt

COPY backend ./backend
COPY deployment/render-model/wildguard_classifier.onnx ./backend/models/render_classifier.onnx
COPY deployment/render-model/labels.json ./backend/models/labels.json
COPY src/assets/images ./src/assets/images
COPY --from=frontend /app/dist ./dist

EXPOSE 10000
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-10000} --workers 1 --threads 1 --timeout 120 --access-logfile - --error-logfile - 'backend.app:create_app()'"]
