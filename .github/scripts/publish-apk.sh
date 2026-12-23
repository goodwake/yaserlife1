#!/usr/bin/env bash
# Puts an APK on the apk-builds branch, so it can be fetched with git.
# Usage: publish-apk.sh <path-to-apk> <file-name>
set -euo pipefail
apk="$1"; name="$2"
work="$RUNNER_TEMP/apk-builds"
remote="https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
rm -rf "$work"
if git ls-remote --exit-code --heads "$remote" apk-builds >/dev/null 2>&1; then
    git clone --depth 1 --branch apk-builds "$remote" "$work"
else
    git init -q -b apk-builds "$work"
    git -C "$work" remote add origin "$remote"
fi
cp "$apk" "$work/$name"
cd "$work"
git config user.name "github-actions"
git config user.email "github-actions@users.noreply.github.com"
git add "$name"
git commit -q -m "Add $name"
for attempt in 1 2 3; do
    git push origin HEAD:apk-builds && exit 0
    git pull --rebase origin apk-builds || true
done
exit 1
