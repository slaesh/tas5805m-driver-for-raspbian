# -------------------------------------------------------------
# Stage 1: Frontend Build (React + Vite)
# -------------------------------------------------------------
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci || npm install

COPY frontend/ ./
RUN npm run build

# -------------------------------------------------------------
# Stage 2: Go Backend Build
# -------------------------------------------------------------
FROM golang:1.23-alpine AS backend-builder
WORKDIR /app/backend

COPY backend/go.mod ./
COPY backend/main.go ./

# Compile completely static Go binary with zero external deps
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /tas58xx-studio main.go

# -------------------------------------------------------------
# Stage 3: Minimal Production Image with ALSA Tools
# -------------------------------------------------------------
FROM alpine:3.20
RUN apk add --no-cache alsa-utils ca-certificates tzdata && \
    mkdir -p /data /var/lib/alsa /run/lock && \
    chmod 777 /data /var/lib/alsa /run/lock

WORKDIR /app

# Copy binary and built frontend assets
COPY --from=backend-builder /tas58xx-studio /app/tas58xx-studio
COPY --from=frontend-builder /app/backend/static /app/static

ENV PORT=8080
ENV STATIC_DIR=/app/static
ENV ALSA_CARD_NAME=LouderRaspberry
ENV CONFIG_PATH=/data/settings.json

VOLUME ["/data"]

EXPOSE 8080

ENTRYPOINT ["/app/tas58xx-studio"]
