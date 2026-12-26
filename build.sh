#!/bin/bash
# Build flow.js from flow/*.js. Needs no Node: esbuild is a plain program.
set -e
cd "$(dirname "$0")/flow"
node_modules/@esbuild/linux-arm64/bin/esbuild main.js --bundle --minify --format=esm --outfile=../flow.js
