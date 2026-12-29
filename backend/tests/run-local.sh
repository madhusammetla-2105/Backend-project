#!/usr/bin/env bash
# Launch a fresh loopback-only MongoDB instance and remove it after the suite.
set -euo pipefail
cd "$(dirname "$0")/.."
MONGOD="${QA_MONGOD_BIN:-mongod}"
if ! command -v "$MONGOD" >/dev/null; then
  printf '%s\n' 'Install mongod locally or set QA_MONGOD_BIN to its executable.' >&2
  exit 2
fi
WORKDIR="$(mktemp -d -t batchtracker-qa.XXXXXXXX)"
export QA_LOCAL_PORT="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
export QA_LOCAL_REPLSET="qa_rs_${RANDOM}_${RANDOM}_$$"
PID=""
cleanup() {
  local status=$?
  if [ -n "$PID" ]; then kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; fi
  if [ "$status" -ne 0 ] && [ -f "$WORKDIR/mongod.log" ]; then tail -20 "$WORKDIR/mongod.log" >&2; fi
  rm -rf -- "$WORKDIR"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$MONGOD" --dbpath "$WORKDIR" --port "$QA_LOCAL_PORT" --bind_ip 127.0.0.1 --nounixsocket --replSet "$QA_LOCAL_REPLSET" --setParameter diagnosticDataCollectionEnabled=false --logpath "$WORKDIR/mongod.log" &
PID=$!
sleep 0.3
if ! kill -0 "$PID" 2>/dev/null; then echo 'Disposable MongoDB exited during startup' >&2; exit 1; fi
node tests/init-local-replica.cjs
QA_MONGODB_URI="mongodb://127.0.0.1:$QA_LOCAL_PORT/?replicaSet=$QA_LOCAL_REPLSET" node tests/regression.cjs
