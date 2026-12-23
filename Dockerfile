# Multi-stage build for CloudStream Web (Axum backend + React SPA + JVM .cs3 runtime)

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN npm ci --no-audit --no-fund && npm run build

FROM eclipse-temurin:21-jdk-jammy AS runtime-jar
WORKDIR /app/cs3-runtime
COPY cs3-runtime ./
RUN chmod +x gradlew && ./gradlew fatJar --no-daemon

FROM rust:1.88-bookworm AS backend
WORKDIR /app
COPY Cargo.toml ./
COPY crates ./crates
COPY src-tauri/src/metadata.rs ./src-tauri/src/metadata.rs
# Provide minimal stub so workspace manifest resolves without desktop deps
COPY src-tauri/Cargo.toml ./src-tauri/Cargo.toml
COPY src-tauri/build.rs ./src-tauri/build.rs
RUN mkdir -p src-tauri/src && touch src-tauri/src/main.rs && \
    cargo build --release -p cs-web

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openjdk-21-jre-headless ffmpeg && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /opt/cloudstream-web
COPY --from=backend /app/target/release/cloudstream-web /opt/cloudstream-web/cloudstream-web
COPY --from=runtime-jar /app/cs3-runtime/build/libs/cs3-runtime-all.jar /opt/cloudstream-web/cs3-runtime-all.jar
COPY --from=frontend /app/dist /opt/cloudstream-web/dist

ENV CS_WEB_BIND=0.0.0.0:8090 \
    CS_DATA_DIR=/opt/cloudstream-web/data \
    CS_STATIC_DIR=/opt/cloudstream-web/dist \
    CS_RUNTIME_JAR=/opt/cloudstream-web/cs3-runtime-all.jar

EXPOSE 8090
VOLUME ["/opt/cloudstream-web/data"]
CMD ["/opt/cloudstream-web/cloudstream-web"]
