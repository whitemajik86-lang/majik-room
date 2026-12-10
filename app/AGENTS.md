# The Majik Room — standalone deployment copy

This directory is NOT the live Muse web artifact. It is a port of the
exported artifact (`~/workspace/majik-room-export/`) prepared for outside
hosting (Railway), at White Majik's order.

- The live artifact still lives in Muse and is still edited only through
  the web-artifact tools. Do not treat this folder as the artifact.
- This copy builds and runs standalone: see `~/workspace/majik-room-deploy/DEPLOY.md`
  for how to build, run, and deploy it.
- `server/src/actions.ts` is the app's original business logic, unchanged
  except for its import line (the Muse space SDK is replaced by the local
  `server/src/sdk.ts` shim). `server/src/server.ts` is the plain Express
  server that replaces the Muse runtime.
- The database here is SQLite (`data/app.db` is the seed copy). Do not run
  sqlite or scripts against the live artifact's database in
  `~/workspace/ts-spaces/music-platform/app.db`.
