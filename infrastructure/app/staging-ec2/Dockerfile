FROM node:22-alpine AS backend-build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --legacy-peer-deps --no-audit --no-fund
COPY backend/tsconfig*.json backend/nest-cli.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev --legacy-peer-deps --no-audit --no-fund

FROM node:22-alpine AS backend
WORKDIR /app
ENV NODE_ENV=production
COPY --from=backend-build /app/package.json ./
COPY --from=backend-build /app/node_modules ./node_modules
COPY --from=backend-build /app/dist ./dist
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_STANDALONE=1 NEXT_PUBLIC_API_URL=/api
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY frontend/next.config.ts frontend/tsconfig.json frontend/postcss.config.mjs frontend/.eslintrc.json ./
COPY backend/src/shared /app/backend/src/shared
COPY frontend/src ./src
RUN npm run build

FROM node:22-alpine AS frontend
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=frontend-build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=frontend-build --chown=node:node /app/frontend/.next/static ./frontend/.next/static
USER node
EXPOSE 3000
CMD ["node", "frontend/server.js"]
