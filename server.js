const path = require('path');
const crypto = require('crypto');
const jsonServer = require('json-server');

const dataDir = '/data';
const server = jsonServer.create();
const router = jsonServer.router(path.join(dataDir, 'db.json'));
const middlewares = jsonServer.defaults();
const rewriter = jsonServer.rewriter(require(path.join(dataDir, 'routes.json')));

server.use(middlewares);
server.use(jsonServer.bodyParser);
server.use(rewriter);

server.delete('/StagedSubmissions', (req, res) => {
  router.db.set('StagedSubmissions', []).write();
  res.status(200).jsonp([]);
});

// Bulk-capable create: accepts a single patient object or an array of them.
server.post('/Patients', (req, res) => {
  const body = req.body;
  const incoming = Array.isArray(body) ? body : [body];

  if (incoming.length === 0) {
    return res.status(400).jsonp({ error: 'Request body must contain at least one patient' });
  }

  const invalid = incoming.findIndex(
    (p) => !p || typeof p !== 'object' || Array.isArray(p) || !p.patient_id
  );
  if (invalid !== -1) {
    return res.status(400).jsonp({
      error: `Patient at index ${invalid} is not a valid object with a patient_id`
    });
  }

  const collection = router.db.get('Patients');
  const existing = collection.value().map((p) => p.patient_id);
  const seen = new Set(existing);
  const duplicate = incoming.find((p) => {
    if (seen.has(p.patient_id)) return true;
    seen.add(p.patient_id);
    return false;
  });
  if (duplicate) {
    return res.status(409).jsonp({ error: `Duplicate patient_id: ${duplicate.patient_id}` });
  }

  const created = incoming.map((p) => ({
    id: p.id || crypto.randomUUID(),
    ...p,
    created_at: p.created_at || new Date().toISOString()
  }));

  collection.push(...created).write();

  res.status(201).jsonp(Array.isArray(body) ? created : created[0]);
});

server.use(router);

const port = process.env.PORT || 4000;
server.listen(port, '0.0.0.0', () => {
  console.log(`JSON Server is running on port ${port}`);
});
