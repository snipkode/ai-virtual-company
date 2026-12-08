FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY shared ./shared
COPY server ./server
COPY client ./client
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/app/data/virtual-company.db

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && mkdir -p /app/data /app/workspace_outputs && chown -R node:node /app

COPY --from=builder --chown=node:node /app/dist ./dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/server/src/index.js"]
