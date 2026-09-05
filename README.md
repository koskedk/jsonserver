# jsonserver

A mock REST API backed by [json-server](https://github.com/typicode/json-server), used to develop against a stable set of fake data without a real backend. Runs in Docker; all data lives in `data/db.json`.

## Quick start

```bash
docker-compose up -d --build
curl http://localhost:4700/api/Sites
```

The API is served on `HOST_PORT` from `.env` (default **4700**, mapped to port 4000 in the container).

If `docker-compose` fails with `mkdir /home/<user>/.docker/buildx: permission denied` or `KeyError: 'ContainerConfig'`:

```bash
export DOCKER_CONFIG=$(mktemp -d)
docker-compose build
docker-compose rm -sf json-server
docker-compose up -d
```

`server.js` is copied into the image at build time, so editing it requires a rebuild. Editing `data/db.json` only requires a container restart.

## Layout

| Path | Purpose |
| --- | --- |
| `server.js` | json-server instance plus the custom routes below |
| `data/db.json` | The database — also where writes are persisted (untracked, see below) |
| `data/routes.json` | URL rewrites; `/api/*` maps to the matching top-level key in `db.json` |
| `data/db.json.bak` | Older snapshot, not used at runtime (untracked) |

## Endpoints

Every top-level collection in `db.json` is exposed under `/api/<Collection>` with full json-server CRUD, filtering, sorting and pagination:

`Contractors`, `Sites`, `FormTemplates`, `FormTemplateDefinitions`, `StagedSubmissions`, `Patients`

```bash
curl 'http://localhost:4700/api/Sites?state=CA&_sort=siteName&_limit=10'
curl 'http://localhost:4700/api/Contractors/019f602c-82c2-7717-982b-98e2c34801ea'
```

Two rewrites are not 1:1 with a collection:

- `GET /api/FormTemplates/:id/definition` → the matching `FormTemplateDefinitions` record
- `POST /api/Submissions/Stage` → appends to `StagedSubmissions`

### Custom routes

**`DELETE /api/StagedSubmissions`** — clears the whole collection (stock json-server only deletes one record at a time). Returns `200` with `[]`.

**`POST /api/Patients`** — creates one patient or a whole list in a single request.

Send an array:

```bash
curl -X POST http://localhost:4700/api/Patients \
  -H 'Content-Type: application/json' \
  -d '[
    {
      "patient_id": "P001",
      "emr_number": "FA0001",
      "national_id": "34567891",
      "first_name": "Mary",
      "last_name": "Akinyi",
      "sex": "F",
      "date_of_birth": "1992-04-12",
      "phone": "0711000001",
      "created_at": "2026-08-13T08:00:00"
    },
    {
      "patient_id": "P002",
      "emr_number": "FA0002",
      "first_name": "John",
      "last_name": "Otieno",
      "sex": "M",
      "date_of_birth": "1988-01-30",
      "phone": "0711000002"
    }
  ]'
```

A single object works too and comes back as a single object — the response mirrors the shape of the request.

Behaviour:

- `id` is generated (uuid) when not supplied; `created_at` is stamped with the current time when omitted. All other fields are stored exactly as sent.
- `201` with the created records on success.
- `400` if the body is empty, or an entry is not an object with a `patient_id` (the message names the offending index).
- `409` if a `patient_id` already exists, or repeats within the same payload — the request is rejected as a whole, nothing is written.

## Editing the data

`data/db.json` is gitignored — the server rewrites it on every POST, so it is local state rather than source. A fresh clone has to be given one before the container will start; any JSON object whose top-level keys are the collections listed above will do.


`data/db.json` is owned by `root`, so edit it through a container rather than directly:

```bash
docker run --rm -v "$PWD/data:/data" node:20-alpine node -e "
const fs=require('fs');
const db=JSON.parse(fs.readFileSync('/data/db.json','utf8'));
db.NewCollection = [];
fs.writeFileSync('/data/db.json', JSON.stringify(db,null,2)+'\n');"
docker-compose restart json-server
```

Do this while the server is stopped or restart it straight after — the running process keeps the database in memory and will overwrite outside edits on its next write.
