FROM node:22-alpine AS web
WORKDIR /build
COPY web/package*.json ./
RUN npm install --no-audit --no-fund
COPY web/ .
RUN npm run build

FROM maven:3.9-eclipse-temurin-21 AS api
WORKDIR /build
COPY api/ .
COPY --from=web /build/dist/ src/main/resources/static/
RUN set -eu; for attempt in 1 2 3; do \
      if mvn -U -B -DskipTests package; then exit 0; fi; \
      echo "Transient Maven dependency failure, retry $attempt/3"; \
      sleep $((attempt * 20)); \
    done; exit 1

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=api /build/target/notepilot-1.0.0.jar app.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java","-Xmx240m","-XX:MaxMetaspaceSize=128m","-jar","app.jar"]