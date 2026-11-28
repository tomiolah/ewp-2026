for dir in ./stage-exports/*/; do
  name=$(basename "$dir")
  img2pdf --pagesize 1920ptx1080pt "$dir"/*.png -o "./stage-exports/${name}.pdf"
done

