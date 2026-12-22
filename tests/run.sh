#!/bin/bash
# Runs every SwordSheets test with Node. Usage: bash tests/run.sh
cd "$(dirname "$0")" || exit 1
fail=0
for t in test_*.js; do
  out=$(node "$t" 2>&1); code=$?
  ok=$(grep -c '^ok' <<<"$out"); bad=$(grep -c 'FAIL' <<<"$out")
  printf '%-20s %3s ok  %s failed\n' "$t" "$ok" "$bad"
  [ $code -ne 0 ] || [ "$bad" -ne 0 ] && { grep FAIL <<<"$out"; fail=1; }
done
exit $fail
