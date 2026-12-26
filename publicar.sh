#!/usr/bin/env bash
# Atualiza o site (branch gh-pages). Cada versão vai para uma pasta própria, para
# o navegador não misturar arquivos novos com antigos guardados em cache.
set -euo pipefail
cd "$(dirname "$0")"
raiz="$PWD"
versao="v$(git rev-parse --short HEAD)"
site="$(mktemp -d)/site"
trap 'cd "$raiz"; git worktree remove --force "$site" 2>/dev/null || true' EXIT
git fetch -q origin gh-pages
git worktree add -q --detach "$site" FETCH_HEAD
(cd "$site" && git rm -rqf . && mkdir -p "$versao")
cp publico/*.js "$site/$versao/"
cp -r src "$site/$versao/src"
sed "s#\\./app\\.js#./$versao/app.js#" publico/index.html > "$site/index.html"
touch "$site/.nojekyll"
cd "$site"
git add -A
if git diff --cached --quiet; then echo "Site já está em $versao"; exit 0; fi
git commit -qm "Site $versao"
git push -q origin HEAD:gh-pages
echo "Publicado: $versao"
