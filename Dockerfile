FROM node:22-alpine AS web
WORKDIR /build
COPY web/package*.json ./
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm_config_onnxruntime_node_install_cuda=skip
RUN npm ci --no-audit --no-fund
COPY web/ .
RUN npm run build

FROM maven:3.9-eclipse-temurin-21 AS api
WORKDIR /build
COPY api/ .
COPY --from=web /build/dist/ src/main/resources/static/
# Render's shared build egress received HTTP 429 for Maven Central repeatedly.
# Use Google's documented HTTPS mirror of Central; keep strict checksums and the
# original Maven Central endpoint as a fallback. No dependency versions change.
RUN set -eu; printf '%s\n' '<settings><mirrors><mirror><id>google-central</id><mirrorOf>central</mirrorOf><url>https://maven-central.storage-download.googleapis.com/maven2/</url></mirror></mirrors></settings>' > /tmp/central-mirror.xml; \
    if mvn -s /tmp/central-mirror.xml -C -U -B -DskipTests package; then exit 0; fi; \
    echo "Central mirror unavailable; retrying official Central"; \
    for attempt in 1 2; do \
      if mvn -C -U -B -DskipTests package; then exit 0; fi; \
      sleep $((attempt * 20)); \
    done; exit 1

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=api /build/target/notepilot-1.0.0.jar app.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java","-Xmx240m","-XX:MaxMetaspaceSize=128m","-jar","app.jar"]