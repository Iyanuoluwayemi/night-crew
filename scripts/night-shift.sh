#!/usr/bin/env bash
# Keeps the crew running all shift: if it dies, start it again from its checkpoint.
export PATH="$HOME/.local/bin:$PATH"
export SONAR_PROJECT_KEY="${SONAR_PROJECT_KEY:-Iyanuoluwayemi_night-crew}"
export GITHUB_REPO="${GITHUB_REPO:-Iyanuoluwayemi/night-crew}"
cd "$(dirname "$0")/.." || exit 1
until node bin/night-crew.js start; do
  echo "$(date -u +%FT%TZ) crew stopped (exit $?), restarting in 10 seconds"
  sleep 10
done
