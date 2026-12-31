FROM node:24.24.0-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
# La cartella nasce già di proprietà di "node": il volume kms_data ne eredita i permessi
RUN mkdir -p /data/kms && chown node:node /data/kms && chmod 700 /data/kms
USER node
EXPOSE 4200
CMD ["node", "src/server.js"]
