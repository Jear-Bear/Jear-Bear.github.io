three.js 0.188.0 (https://threejs.org), MIT license, see LICENSE. Loaded only when the studio is switched to 3D
(scripts/manage/studio-3d.js).

three.min.js is one file with only the parts the studio uses, made from the npm package with esbuild:
export those names from an entry.js (the "import * as T" uses in studio-3d.js and studio-3d-room.js, plus
RoundedBoxGeometry, mergeGeometries, RoomEnvironment, EffectComposer, RenderPass, UnrealBloomPass and OutputPass
from three/examples/jsm), then
  npx esbuild entry.js --bundle --minify --format=esm --target=es2022 --outfile=three.min.js
Raise the ?v= in both files when it changes.
