FROM node:22-bookworm-slim AS frontend
WORKDIR /app/frontend
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8000 \
    TRACE_HOST=0.0.0.0 \
    TRACE_DB=/app/data/runtime/trace.sqlite \
    TRACE_DEMO=false \
    TRACE_FRONTEND_DIR=/app/frontend/out
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node backend/ ./backend/
COPY --chown=node:node intelligence/ ./intelligence/
COPY --chown=node:node shared/ ./shared/
COPY --chown=node:node data/evaluation/ ./data/evaluation/
COPY --chown=node:node evaluation/results/baseline-comparison.json ./evaluation/results/baseline-comparison.json
COPY --from=frontend --chown=node:node /app/frontend/out ./frontend/out/
RUN mkdir -p /app/data/runtime && chown node:node /app/data/runtime
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "backend/server.mjs"]
