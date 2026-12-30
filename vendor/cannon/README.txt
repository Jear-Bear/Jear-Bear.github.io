cannon-es 0.20.0 (https://github.com/pmndrs/cannon-es), MIT license, see LICENSE. The weight and tumbling of the small
things in the studio's 3D room (scripts/manage/studio-3d-things.js).

cannon.min.js is made from the npm package with esbuild: export the names that file uses from an entry.js, then
  npx esbuild entry.js --bundle --minify --format=esm --target=es2022 --outfile=cannon.min.js
Raise its ?v= there when it changes.
