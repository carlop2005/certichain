# Nodo Hardhat locale e deploy dei contratti (ARCHITETTURA.md §2.1).
# La stessa immagine serve a "blockchain" e "deployer".
# Contesto di build: la radice del repository. Richiede la cartella /contracts.
FROM node:24.24.0-bookworm-slim

ENV HARDHAT_DISABLE_TELEMETRY_PROMPT=true
WORKDIR /app/contracts

COPY contracts/package.json contracts/package-lock.json ./
RUN npm ci

COPY contracts/ ./
# Compila durante la build: all'avvio non serve scaricare il compilatore
RUN npx hardhat compile

EXPOSE 8545
CMD ["npx", "hardhat", "node", "--hostname", "0.0.0.0"]
