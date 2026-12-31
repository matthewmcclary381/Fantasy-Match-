#!/bin/sh
cd "$(dirname "$0")"
exec node ops/cli.mjs "${1:-status}"
