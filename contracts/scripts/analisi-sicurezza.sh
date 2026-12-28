#!/usr/bin/env bash
set -euo pipefail

# Esegue Slither e Mythril sui due contratti secondo §7.1 di ARCHITETTURA.md.
# Richiede solc-static-linux v0.8.28 salvato in .tools/solc (eseguibile)
# e .tools/solc.json con remappings e optimizer paris.

if [[ ! -x ".tools/solc" ]]; then
  echo "Errore: .tools/solc non trovato o non eseguibile (solc-static-linux v0.8.28)." >&2
  exit 1
fi

if [[ ! -f ".tools/solc.json" ]]; then
  mkdir -p .tools
  cat > .tools/solc.json <<'EOF'
{"remappings":["@openzeppelin/=/src/node_modules/@openzeppelin/"],"optimizer":{"enabled":true,"runs":200},"evmVersion":"paris"}
EOF
fi

echo "=== Slither: CertiChain ==="
slither contracts/CertiChain.sol \
  --solc .tools/solc \
  --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" \
  --solc-args "--optimize --optimize-runs 200 --evm-version paris" \
  --filter-paths "node_modules" \
  --fail-high

echo "=== Slither: MultiSigGovernance ==="
slither contracts/MultiSigGovernance.sol \
  --solc .tools/solc \
  --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" \
  --solc-args "--optimize --optimize-runs 200 --evm-version paris" \
  --filter-paths "node_modules" \
  --fail-high

echo "=== Mythril: CertiChain ==="
docker run --rm -v "$PWD":/src:ro --entrypoint sh mythril/myth:0.24.8 \
  -c "SOLC=/src/.tools/solc myth analyze /src/contracts/CertiChain.sol:CertiChain --solc-json /src/.tools/solc.json --execution-timeout 600"

echo "=== Mythril: MultiSigGovernance ==="
docker run --rm -v "$PWD":/src:ro --entrypoint sh mythril/myth:0.24.8 \
  -c "SOLC=/src/.tools/solc myth analyze /src/contracts/MultiSigGovernance.sol:MultiSigGovernance --solc-json /src/.tools/solc.json --execution-timeout 600"

echo "Analisi di sicurezza completata."