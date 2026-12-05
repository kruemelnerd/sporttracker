# syntax=docker/dockerfile:1
FROM node:26-bookworm@sha256:9f86aa4ebc43c4d83c6c53ed61ec5b969a5204c6c59af9ff36a1d566b9b6218f AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
RUN PLAYWRIGHT_BROWSERS_PATH=/browsers ./node_modules/.bin/playwright install --only-shell chromium && \
    mkdir /pdf-browser && mv /browsers/chromium_headless_shell-* /pdf-browser/
COPY frontend/ ./
RUN npm run build

FROM eclipse-temurin:25-jdk-noble@sha256:e1a6ad3d4280bd8c0e501c240b51c85534caf2322a2ae9156fc64ed263f3892f AS backend
WORKDIR /workspace
COPY . ./
COPY --from=frontend /frontend/dist /frontend-build
WORKDIR /workspace/backend
ARG BUILD_COMMIT=""
RUN --mount=type=cache,target=/root/.gradle/caches \
    --mount=type=cache,target=/root/.gradle/wrapper \
    ./gradlew --no-daemon --max-workers=2 -PbuildCommit="$BUILD_COMMIT" -PfrontendBuildOutput=/frontend-build bootJar && \
    mkdir -p /healthcheck && javac -d /healthcheck /workspace/docker/healthcheck/Healthcheck.java

FROM eclipse-temurin:25-jre-noble@sha256:5136db48248b6159e43f6f1ce535fa5d06eb8848f1afbb13d31f4ac1c7f8cc66 AS runtime
WORKDIR /app
RUN sed -i 's|http://archive.ubuntu.com/|https://archive.ubuntu.com/|; s|http://security.ubuntu.com/|https://security.ubuntu.com/|' /etc/apt/sources.list.d/ubuntu.sources && \
    apt-get -o Acquire::Retries=0 update && \
    apt-get -o Acquire::Retries=0 install --only-upgrade --yes --no-install-recommends apt libapt-pkg6.0t64 libbrotli1 && \
    apt-get -o Acquire::Retries=0 install --yes --no-install-recommends \
      fonts-liberation fontconfig libasound2t64 libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libatomic1 \
      libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libx11-6 libxcb1 libxcomposite1 \
      libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 && \
    dpkg-query -W apt libapt-pkg6.0t64 | cut -f2 | while read -r version; do dpkg --compare-versions "$version" ge 2.8.4ubuntu0.1 || exit 1; done && \
    rm -rf /var/lib/apt/lists/* && \
    groupadd --system --gid 10001 app && \
    useradd --system --uid 10001 --gid 10001 --no-create-home app && \
    mkdir /data /pdf-cache && chown 10001:10001 /data /pdf-cache
COPY --from=backend --chown=10001:10001 /workspace/backend/build/libs/running-dashboard-backend-0.1.0-SNAPSHOT.jar /app/app.jar
COPY --from=backend --chown=10001:10001 /healthcheck/Healthcheck.class /healthcheck/Healthcheck.class
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY --from=frontend /pdf-browser/ /app/browsers/
COPY --from=frontend /frontend/node_modules/playwright-core /app/pdf/node_modules/playwright-core
COPY --from=frontend /frontend/dist /app/pdf/dist
COPY --from=frontend /frontend/render-pdf.mjs /app/pdf/render-pdf.mjs
ENV SPRING_PROFILES_ACTIVE=container \
    DATA_DIRECTORY=/data \
    PDF_RENDER_SCRIPT=/app/pdf/render-pdf.mjs \
    PLAYWRIGHT_BROWSERS_PATH=/app/browsers
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
