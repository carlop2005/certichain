# Si costruisce dalla radice del repository, perché serve anche /shared.
# 1) costruisce il sito
FROM node:24.24.0-bookworm-slim AS build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
COPY shared /app/shared
# Valori pubblici: finiscono nel sito e chiunque può leggerli. Mai metterci un segreto.
ARG VITE_CHAIN_ID
ARG VITE_RPC_URLS
ARG VITE_API_URL
ARG VITE_SPID_URL
ENV VITE_CHAIN_ID=$VITE_CHAIN_ID VITE_RPC_URLS=$VITE_RPC_URLS VITE_API_URL=$VITE_API_URL VITE_SPID_URL=$VITE_SPID_URL
RUN npm run build

# 2) lo distribuisce con nginx
FROM nginx:1.30.9-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
