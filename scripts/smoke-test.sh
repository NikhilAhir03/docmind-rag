#!/usr/bin/env bash
# End-to-end smoke test against a running stack (docker compose up).
# Goes through the public API exactly like the web app does:
# register -> upload PDF -> wait until processed -> ask -> check streamed, cited answer
# -> usage -> delete -> check the vectors are gone.
#
#   ./scripts/smoke-test.sh                  # default http://localhost:8000
#   API=http://localhost:5173 ./scripts/smoke-test.sh   # through the web app's proxy
set -euo pipefail

API="${API:-http://localhost:8000}"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PDF="$ROOT/eval/corpus/northwind-handbook.pdf"
EMAIL="smoke-$(date +%s)@example.com"

pass() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗ %s\033[0m\n' "$1"; exit 1; }
need() { command -v "$1" >/dev/null || fail "missing tool: $1"; }
need curl; need jq

# curl wrapper: prints the status and response body when a request fails.
call() {
  local out status
  out=$(mktemp)
  status=$(curl -sS -o "$out" -w '%{http_code}' "$@") || status=000
  if [[ $status != 2* ]]; then
    echo "  HTTP $status from: curl $*" >&2
    head -c 3000 "$out" >&2; echo >&2
    rm -f "$out"
    fail "request failed"
  fi
  cat "$out"; rm -f "$out"
}

echo "Smoke test against $API"

# 1. Wait for the stack
for i in $(seq 1 90); do
  if curl -fsS "$API/up" >/dev/null 2>&1; then break; fi
  [ "$i" = 90 ] && fail "Laravel did not come up"
  sleep 2
done
pass "Laravel is up"

# 2. Register
TOKEN=$(call -X POST "$API/api/register" -H 'Accept: application/json' -H 'Content-Type: application/json' \
  -d "{\"name\":\"Smoke Test\",\"email\":\"$EMAIL\",\"password\":\"smoke-password-123\"}" | jq -r .token)
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] || fail "register returned no token"
AUTH=(-H "Authorization: Bearer $TOKEN" -H 'Accept: application/json')
pass "registered $EMAIL"

# 3. Upload
DOC=$(call -X POST "$API/api/documents" "${AUTH[@]}" -F "file=@$PDF;type=application/pdf")
DOC_ID=$(echo "$DOC" | jq -r .data.id)
[ "$(echo "$DOC" | jq -r .data.status)" = uploaded ] || fail "unexpected upload response: $DOC"
pass "uploaded document $DOC_ID"

# 4. Wait for queue -> AI service -> pgvector -> signed callback
STATUS=""
for i in $(seq 1 90); do
  DOC=$(call "$API/api/documents/$DOC_ID" "${AUTH[@]}")
  STATUS=$(echo "$DOC" | jq -r .data.status)
  [ "$STATUS" = ready ] && break
  [ "$STATUS" = failed ] && fail "processing failed: $(echo "$DOC" | jq -r .data.error)"
  sleep 2
done
[ "$STATUS" = ready ] || fail "document stuck in '$STATUS'"
CHUNKS=$(echo "$DOC" | jq -r .data.chunk_count)
[ "$CHUNKS" -gt 0 ] || fail "no chunks"
pass "document processed: $CHUNKS chunks"

# 5. Conversation + streamed question
CONV_ID=$(call -X POST "$API/api/conversations" "${AUTH[@]}" -H 'Content-Type: application/json' \
  -d "{\"document_ids\":[$DOC_ID]}" | jq -r .data.id)
pass "created conversation $CONV_ID"

STREAM=$(curl -fsSN -X POST "$API/api/conversations/$CONV_ID/messages" \
  -H "Authorization: Bearer $TOKEN" -H 'Accept: text/event-stream' -H 'Content-Type: application/json' \
  -d '{"content":"How many days of paid annual leave do full-time employees get?"}')
echo "$STREAM" | grep -q '^event: sources' || fail "no sources event in stream"
echo "$STREAM" | grep -q '^event: token' || fail "no token events in stream"
echo "$STREAM" | grep -q '^event: done' || { echo "$STREAM" | tail -5; fail "stream did not finish"; }
ANSWER=$(echo "$STREAM" | grep '^data:' | sed 's/^data: //' | jq -rs 'map(select(type=="object" and has("text")) | .text) | join("")')
echo "    answer: ${ANSWER:0:160}"
echo "$ANSWER" | grep -q '24' || fail "answer does not mention 24 days"
echo "$ANSWER" | grep -qE '\[[0-9]+\]' || fail "answer has no citation"
DONE=$(echo "$STREAM" | grep -A1 '^event: done' | tail -1 | sed 's/^data: //')
CITED_PAGE=$(echo "$DONE" | jq -r '.citations[0].page')
[ "$CITED_PAGE" = 2 ] || fail "expected a citation to page 2, got: $(echo "$DONE" | jq -c .citations)"
pass "streamed answer cites page $CITED_PAGE"

# 6. Saved message + usage
SAVED=$(call "$API/api/conversations/$CONV_ID" "${AUTH[@]}" | jq '.data.messages | length')
[ "$SAVED" = 2 ] || fail "expected 2 saved messages, got $SAVED"
QUESTIONS=$(call "$API/api/usage" "${AUTH[@]}" | jq .data.today.questions)
[ "$QUESTIONS" = 1 ] || fail "usage shows $QUESTIONS questions"
pass "question and answer saved; usage counts 1 question"

# 7. Delete -> file and vectors removed
curl -fsS -o /dev/null -w '%{http_code}' -X DELETE "$API/api/documents/$DOC_ID" "${AUTH[@]}" | grep -q 204 || fail "delete failed"
if command -v docker >/dev/null && [ -z "${SKIP_DB_CHECK:-}" ]; then
  LEFT=$(docker compose exec -T postgres psql -U docmind -d docmind -tAc "SELECT count(*) FROM document_chunks WHERE document_id = $DOC_ID")
  [ "$LEFT" = 0 ] || fail "$LEFT chunks left after delete"
  pass "document deleted and its vectors removed"
else
  pass "document deleted"
fi

echo "All smoke checks passed."
