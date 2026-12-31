FROM node:24.24.0-bookworm-slim
WORKDIR /app
COPY package.json utenti.json ./
COPY src ./src
USER node
EXPOSE 4100
CMD ["node", "src/server.js"]
