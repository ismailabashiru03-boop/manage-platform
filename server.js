const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 10000;
const DEFAULTS_PATH = path.join(__dirname, 'defaults.json');
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
function universalLogin(req, res) {
  const body = req.body || {};
  const inputPass = body.password  body.pass  body.adminPassword  body.pwd  "";
  const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'admin123';
  if (inputPass === ADMIN_PASS) {
    return res.json({ ok: true, success: true, token: 'admin-token-xyz' });
  } else {
    return res.status(401).json({ ok: false, error: 'Wrong password' });
  }
}
app.post('/api/admin/login', universalLogin);
app.get('/api/admin/login', universalLogin);
app.post('/api/admin/verify', universalLogin);
app.post('/api/admin/auth', universalLogin);
app.post('/api/login', universalLogin);
app.all('/api/admin/*', universalLogin);
app.get('/api/config', (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(DEFAULTS_PATH, 'utf8'))); } catch { res.status(500).json({ error: 'no defaults' }); }
});
app.get('/api/defaults', (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(DEFAULTS_PATH, 'utf8'))); } catch { res.status(500).json({ error: 'no defaults' }); }
});
app.post('/api/admin/save', (req, res) => {
  try { fs.writeFileSync(DEFAULTS_PATH, JSON.stringify(req.body, null, 2)); res.json({ ok: true }); } catch { res.status(500).json({ error: 'save fail' }); }
});
app.use('/api', (req, res) => res.status(404).json({ error: 'API not found ' + req.originalUrl }));
app.use(express.static(__dirname));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.listen(PORT, () => console.log("Running on " + PORT + " - FINAL FIX READY"));
