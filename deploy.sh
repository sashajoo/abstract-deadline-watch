#!/bin/bash
# Build the page + calendar feed and deploy to Cloudflare Workers.
set -euo pipefail
cd "$(dirname "$0")"
python3 build.py
node --check worker/worker.js
cd worker && npx --yes wrangler@4 deploy
