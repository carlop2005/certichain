# Si costruisce dalla radice del repository, perché serve anche /shared:
#   docker build -f backend/Dockerfile -t certichain-backend .
FROM node:24.24.0-bookworm-slim
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/src ./src
COPY shared /app/shared
RUN mkdir -p /data/pec-outbox && chown node:node /data/pec-outbox
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
