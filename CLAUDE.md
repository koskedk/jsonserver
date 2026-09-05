# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A mock REST API for frontend development: `json-server` 0.17.4 wrapped in a thin Express layer (`server.js`) and run in Docker. There are no tests, no linter, and no `package.json` — the single dependency is installed inside the image by the Dockerfile.

## Commands

`~/.docker` is root-owned and `docker compose` v2 is not installed, so builds need a writable config dir and the v1 binary:

```bash
export DOCKER_CONFIG=$(mktemp -d)
docker-compose build
docker-compose rm -sf json-server   # v1 fails with KeyError: 'ContainerConfig' if it inspects the old container
docker-compose up -d
docker logs -f json-server
```

`server.js` is `COPY`'d into the image, so **any change to it requires a rebuild + container recreate**, not just a restart. Changes to `data/` are picked up by restarting the container (`data/` is a bind mount).

Smoke-test against the host port from `.env` (`HOST_PORT=4700`):

```bash
curl -s http://localhost:4700/api/Patients | head
```

## Architecture

**Middleware order in `server.js` is the whole design.** The rewriter runs *before* the custom route handlers, which run *before* the json-server router:

```
defaults → bodyParser → rewriter → custom handlers → router
```

So a custom handler must be registered against the **rewritten** path (`/Patients`, `/StagedSubmissions`), not the client-facing one (`/api/Patients`). Register any new handler between the rewriter and `server.use(router)`; anything reaching the router afterwards gets stock json-server CRUD for free.

**`data/routes.json`** maps client paths to collections. The catch-all `"/api/*": "/$1"` means every top-level key in `db.json` is already exposed under `/api/<Key>`; the entries above it exist only for paths that don't map 1:1 (e.g. `/api/Submissions/Stage` → `StagedSubmissions`).

**`data/db.json`** is the database *and* the persistence layer — json-server writes mutations straight back to the file via lowdb. It is `root`-owned while the host user is not root, so the host user cannot edit it directly. To add a collection or seed data, go through a container:

```bash
docker run --rm -v "$PWD/data:/data" node:20-alpine node -e "
const fs=require('fs');const db=JSON.parse(fs.readFileSync('/data/db.json','utf8'));
db.NewCollection ||= []; fs.writeFileSync('/data/db.json', JSON.stringify(db,null,2)+'\n');"
```

Do this while the server is stopped, or restart it right after — the running process holds `db.json` in memory and will overwrite external edits on its next write. `data/db.json` and `data/db.json.bak` are both gitignored — the file is mutable local state, not source, so a fresh clone must be given one before the container will start. `data/db.json.bak` is an older, unused snapshot with lowercase collection names.

**Custom handlers** exist to cover what json-server can't do:

- `DELETE /StagedSubmissions` — truncates the collection (json-server only deletes by id).
- `POST /Patients` — accepts an array *or* a single object (json-server only accepts one object per request). Fills in `id` and `created_at` when absent, returns 400 on a missing `patient_id`, 409 on a duplicate one, and mirrors the request shape in the response (array in → array out).

Collections are PascalCase (`Contractors`, `Sites`, `FormTemplates`, `FormTemplateDefinitions`, `StagedSubmissions`, `Patients`) — the URL path must match that casing.
