#!/usr/bin/env bash
# The mechanical half of the fork: every "ovis" becomes "pastir", in file
# contents and in file names, and every address of the original project's
# infrastructure becomes one that cannot resolve. Kept as a script so a later
# upstream release can be taken the same way: run this on the upstream tree,
# then replay Pastir's own commits on top.
#
#   scripts/pastir-rename.sh            # in a clean checkout of upstream
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# Not renamed: the licence and the notices name the original authors, and the
# changelog is upstream's history.
KEEP='^(LICENSE|THIRD_PARTY_NOTICES\.md|CHANGELOG\.md|changelog\.d/|release-summaries\.json|scripts/pastir-rename\.sh)'

git ls-files -z | grep -zEv "$KEEP" | while IFS= read -r -d '' f; do
  [[ -f "$f" && ! -L "$f" ]] || continue
  grep -Iq . "$f" 2>/dev/null || continue   # text files only
  grep -qi 'ovis\|devswha' "$f" || continue
  perl -pi -e '
    # the original project'"'"'s hosts first, so no renamed name ever resolves
    s{raw\.githubusercontent\.com/ovis-sh/ovis}{raw.githubusercontent.com/lazartravica/pastir}g;
    s{github\.com/ovis-sh/ovis}{github.com/lazartravica/pastir}g;
    s{ovis-sh/ovis}{lazartravica/pastir}g;
    s{[A-Za-z0-9.-]*devswha\.workers\.dev}{pastir.invalid}g;
    s{[A-Za-z0-9.-]*ovis-app\.pages\.dev}{pastir.invalid}g;
    s{((?:[a-z0-9-]+\.)*)ovis\.sh\b}{${1}pastir.invalid}g;
    # then the name itself; "provision" and "improvise" are the only words that hold it
    s/(?<![Pp][Rr])ovis/pastir/g;
    s/(?<![Pp][Rr])OVIS/PASTIR/g;
    s/Ovis/Pastir/g;
  ' "$f"
done

# File and folder names, deepest first so a renamed folder does not move the
# paths still to come.
git ls-files | grep -Ev "$KEEP" | awk -F/ '{ print NF "\t" $0 }' | sort -rn | cut -f2- | while IFS= read -r f; do
  [[ -e "$f" ]] || continue
  new="$(printf '%s' "$f" | perl -pe 's/(?<![Pp][Rr])ovis/pastir/g; s/(?<![Pp][Rr])OVIS/PASTIR/g; s/Ovis/Pastir/g')"
  [[ "$new" == "$f" ]] && continue
  mkdir -p "$(dirname "$new")"
  git mv -k "$f" "$new"
done
