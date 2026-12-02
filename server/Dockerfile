# Build from the repository root:  docker build -f server/Dockerfile -t aio-cloud .
FROM node:24-alpine
WORKDIR /app
# FocusTrack works in local time (day bounds, "09:00"): without a zone the container runs in UTC
RUN apk add --no-cache tzdata && mkdir -p /data && chown node:node /data
COPY server/package.json ./
COPY server/src ./src
COPY server/web ./web
COPY src/tt ./ft
ENV PORT=8080 DATA_DIR=/data NODE_ENV=production TZ=Europe/Amsterdam
USER node
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1
CMD ["node", "src/server.js"]
