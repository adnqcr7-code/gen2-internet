# Setup after cloning/unzipping

```bash
npm install
npm test
```

If `npm test` fails with `Cannot find package '@gen2/protocol'`, the
workspace symlinks weren't created. Fix with:

```bash
mkdir -p node_modules/@gen2
for pkg in common discovery identity payments protocol provenance sdk security storage; do
  ln -sfn "../../packages/$pkg" "node_modules/@gen2/$pkg"
done
```

Then try it live:
```bash
node --experimental-strip-types apps/node/src/quickstart.ts
```
