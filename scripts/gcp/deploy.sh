#!/usr/bin/env bash
# Deploy di farmaco-chiaro su Cloud Run (regione Milano, europe-west8).
#
# Uso:
#   ./scripts/gcp/deploy.sh              # build + push immagini + deploy entrambi i servizi
#   ./scripts/gcp/deploy.sh --skip-build # deploy senza rebuild (immagini già pushate)
#
# Prerequisiti:
#   - gcloud autenticato (progetto farmaco-chiaro, API run/secretmanager abilitate)
#   - docker login ghcr.io effettuato (PAT con write:packages)
#   - 4 secret in Secret Manager: qdrant-api-key, openrouter-api-key,
#     internal-proxy-secret, cron-secret
#   - Vercel CLI autenticata (per il pull delle variabili di configurazione)
set -euo pipefail

PROJECT="farmaco-chiaro"
REGION="europe-west8"
OWNER="devsu88"
API_IMAGE="ghcr.io/${OWNER}/farmaco-chiaro-api:latest"
WEB_IMAGE="ghcr.io/${OWNER}/farmaco-chiaro-web:latest"
API_SERVICE="farmaco-chiaro-api"
WEB_SERVICE="farmaco-chiaro-web"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

ENV_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE"' EXIT

# 1) Variabili di configurazione (NON sensibili) dall'ambiente production Vercel.
#    Le due API key arrivano da Secret Manager, non da qui.
cd "$ROOT"
vercel env pull "$ENV_FILE" --environment=production --project farmaco-chiaro --yes

env_kv() {
  local out="" k v
  for k in "$@"; do
    v="$(grep -m1 "^${k}=" "$ENV_FILE" | cut -d= -f2- | tr -d '\r' | sed "s/^['\"]//; s/['\"]$//")"
    if [ -z "$v" ]; then
      echo "ERRORE: variabile ${k} assente nel pull Vercel" >&2
      return 1
    fi
    out+="${k}=${v},"
  done
  printf '%s' "${out%,}"
}

BACKEND_ENV="$(env_kv QDRANT_URL OPENROUTER_BASE_URL CHAT_MODEL SIMPLIFY_MODEL \
  LLM_TIMEOUT RETRIEVAL_MODE EMBEDDING_MODEL EMBEDDING_TIMEOUT \
  EMBEDDING_BATCH_SIZE EMBEDDING_DIMENSIONS TTS_MODEL TTS_VOICE TTS_TIMEOUT \
  TTS_MAX_CHARS TTS_SAMPLE_RATE)"

# 2) Build e push delle immagini (pubbliche su ghcr.io).
if [ "${1:-}" != "--skip-build" ]; then
  docker build -t "$API_IMAGE" "$ROOT/backend"
  docker build -t "$WEB_IMAGE" "$ROOT/frontend"
  docker push "$API_IMAGE"
  docker push "$WEB_IMAGE"
fi

# 2b) Risolve i tag in digest immutabili: il mirror di pull di Cloud Run può
#     servire un manifest stantio per un tag mutabile già pullato in passato.
image_digest() {
  docker buildx imagetools inspect "$1" 2>/dev/null | awk '/^Digest:/{print $2}'
}
API_DIGEST="$(image_digest "$API_IMAGE")"
WEB_DIGEST="$(image_digest "$WEB_IMAGE")"
if [ -z "$API_DIGEST" ] || [ -z "$WEB_DIGEST" ]; then
  echo "ERRORE: impossibile risolvere il digest da ghcr.io" >&2
  exit 1
fi
API_IMAGE_REF="${API_IMAGE%:*}@${API_DIGEST}"
WEB_IMAGE_REF="${WEB_IMAGE%:*}@${WEB_DIGEST}"

# 3) Deploy backend (FastAPI).
gcloud run deploy "$API_SERVICE" \
  --image "$API_IMAGE_REF" --project "$PROJECT" --region "$REGION" \
  --allow-unauthenticated --cpu 1 --memory 2Gi \
  --timeout 300 --min-instances 0 --max-instances 2 --no-cpu-boost \
  --set-env-vars "$BACKEND_ENV" \
  --set-secrets="QDRANT_API_KEY=qdrant-api-key:latest,OPENROUTER_API_KEY=openrouter-api-key:latest,INTERNAL_PROXY_SECRET=internal-proxy-secret:latest,CRON_SECRET=cron-secret:latest"

API_URL="$(gcloud run services describe "$API_SERVICE" \
  --project "$PROJECT" --region "$REGION" --format='value(status.url)')"

# 4) Deploy frontend (Next.js standalone).
gcloud run deploy "$WEB_SERVICE" \
  --image "$WEB_IMAGE_REF" --project "$PROJECT" --region "$REGION" \
  --allow-unauthenticated --cpu 0.5 --memory 512Mi \
  --timeout 300 --min-instances 0 --max-instances 2 --no-cpu-boost \
  --set-env-vars "BACKEND_URL=${API_URL}" \
  --set-secrets="INTERNAL_PROXY_SECRET=internal-proxy-secret:latest,CRON_SECRET=cron-secret:latest"

WEB_URL="$(gcloud run services describe "$WEB_SERVICE" \
  --project "$PROJECT" --region "$REGION" --format='value(status.url)')"

# 5) FRONTEND_ORIGINS (CORS sul backend): l'URL del web è noto solo dopo il suo
#    primo deploy; --update-env-vars aggiunge la chiave senza toccare le altre.
gcloud run services update "$API_SERVICE" \
  --project "$PROJECT" --region "$REGION" \
  --update-env-vars "FRONTEND_ORIGINS=${WEB_URL}"

echo
echo "Deploy completato."
echo "  API: ${API_URL}"
echo "  Web: ${WEB_URL}"
