cd ./stage-exports
for f in [0-9][0-9]\ -\ *.pdf; do mv "$f" "${f#[0-9][0-9] - }"; done

