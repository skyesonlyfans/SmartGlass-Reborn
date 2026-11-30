#!/bin/sh
# Build and run the host tests for the XEX's protocol core.
set -e
cd "$(dirname "$0")"
OUT="${TMPDIR:-/tmp}/sgr-host-tests"
mkdir -p "$OUT"
gcc -std=gnu17 -O2 -g -Wall -Wextra -Werror -Isrc -DSGR_HOST \
    src/sg_sha1.c src/sg_util.c src/sg_json.c src/sg_state.c src/sg_ws.c \
    tests/host_tests.c -o "$OUT/host_tests" -lpthread
"$OUT/host_tests"
