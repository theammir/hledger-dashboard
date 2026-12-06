#!/usr/bin/env bash
# First-pass privacy review of exported traces by a cheap model.
#
# Reading every exported line for private details is slow and repetitive, so a
# small model lists candidates and the main agent decides which ones to redact
# (see SKILL.md). The files are inlined into the prompt with line numbers, so
# the reviewer needs no tools and cannot modify anything.
#
# Usage: review.sh <file.md>...    (prints a Markdown table of findings)
# Model: TRACE_REVIEW_PROVIDER (default claude), TRACE_REVIEW_MODEL (default claude-haiku-5-5)
set -euo pipefail

[[ $# -gt 0 ]] || { echo "usage: $0 <file.md>..." >&2; exit 2; }

skill_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(git rev-parse --show-toplevel)"

message="$(cat "$skill_dir/review-prompt.md")"
for file in "$@"; do
  rel="$(realpath --relative-to="$repo" "$file" 2>/dev/null || echo "$file")"
  message+=$'\n\n===== '"$rel"$' =====\n'"$(awk '{ printf "%d: %s\n", NR, $0 }' "$file")"
done

# Run outside the repository so the reviewer's own session is not listed among
# this repo's sessions by export.mjs --list.
cd "${TMPDIR:-/tmp}"
jcode run --no-update --json \
  -p "${TRACE_REVIEW_PROVIDER:-claude}" \
  -m "${TRACE_REVIEW_MODEL:-claude-haiku-5-5}" \
  "$message" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).text))'
