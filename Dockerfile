FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public

# The commit this image was built from; the updater compares it with GitHub.
ARG BUILD_SHA=bundled
ENV BUILD_SHA=${BUILD_SHA}

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3000
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

# The supervisor runs the server and keeps it updated from GitHub.
CMD ["node", "server/supervisor.js"]
