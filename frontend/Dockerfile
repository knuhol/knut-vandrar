ARG NODE_VERSION
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
COPY .npmrc ./
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .

FROM base AS development
ARG FRONTEND_INTERNAL_PORT
EXPOSE ${FRONTEND_INTERNAL_PORT}
CMD ["sh", "./scripts/docker-entrypoint.sh"]

FROM base AS production
ARG FRONTEND_INTERNAL_PORT
ARG FRONTEND_HOST
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SOURCE_REVISION
ENV FRONTEND_HOST=${FRONTEND_HOST} NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} NEXT_PUBLIC_SOURCE_REVISION=${NEXT_PUBLIC_SOURCE_REVISION}
RUN npm run build \
    && npm prune --omit=dev --ignore-scripts --offline --no-audit \
    && rm -rf /usr/local/lib/node_modules/npm /root/.npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx
EXPOSE ${FRONTEND_INTERNAL_PORT}
CMD ["sh", "-c", "exec node node_modules/next/dist/bin/next start --hostname \"$FRONTEND_HOST\""]
