FROM node:22-bookworm AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/todo/ apps/todo/
COPY shared/ shared/
RUN npm ci --workspace=@openoak/todo

FROM dependencies AS migration
ENV NODE_ENV=production
USER node
CMD ["npm", "run", "migrate:deploy", "--workspace=@openoak/todo"]

FROM dependencies AS build
ARG OPENOAK_GIT_SHA
ENV NEXT_TELEMETRY_DISABLED=1
# These build-only values allow route compilation without a database or secrets.
RUN DATABASE_URL=postgresql://build@127.0.0.1/open_todo \
    BETTER_AUTH_SECRET=build-only-placeholder-for-route-compilation \
    OPENOAK_TODO_STANDALONE=1 \
    npm run build --workspace=@openoak/todo

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/apps/todo/.next/standalone/ ./
COPY --from=build --chown=node:node /app/apps/todo/.next/static/ apps/todo/.next/static/
COPY --from=build --chown=node:node /app/apps/todo/public/ apps/todo/public/
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]
CMD ["node", "apps/todo/server.js"]
