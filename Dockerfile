FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DJANGO_SETTINGS_MODULE=config.railway
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt whitenoise==6.12.0 && useradd --create-home sitrah
COPY backend/ ./
COPY --from=ui /ui/dist /app/public
COPY railway-start.sh /app/
CMD ["sh", "/app/railway-start.sh"]
