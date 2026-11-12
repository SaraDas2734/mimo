FROM node:24-bookworm-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
ENV VITE_SUPABASE_PUBLISHABLE_KEY=${VITE_SUPABASE_PUBLISHABLE_KEY}
# Same origin: React and FastAPI are served by the same container.
ENV VITE_API_URL=/
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" && npm run build

FROM python:3.13-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FRONTEND_DIST=/app/frontend/dist PORT=10000
RUN apt-get update && apt-get install -y --no-install-recommends graphviz fonts-dejavu-core fonts-freefont-ttf \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home mimo
WORKDIR /app/backend
COPY backend/requirements-deploy.txt ./
RUN pip install --no-cache-dir -r requirements-deploy.txt
COPY --chown=mimo:mimo backend/ ./
COPY --from=frontend --chown=mimo:mimo /build/frontend/dist /app/frontend/dist
USER mimo
EXPOSE 10000
CMD ["python", "serve.py"]
