const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 10000;

const DEFAULTS_PATH = path.join(__dirname, 'defaults.json');

app.use(express.json());
app.use(express.static(__dirname));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Get config for main site
app.get('/api/config', (req, res) => {
  try {
    const data = fs.readFileSync(DEFAULTS_PATH, 'utf8');
    res.json(JSON.parse(data));
  } catch (e) {
    res.status(500).json({ error: 'Cannot read defaults.json' });
  }
});

// Admin login
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'admin123';
  
  if (password === ADMIN_PASS) {
    res.json({ ok: true, token: 'admin-token' });
  } else {
    res.status(401).json({ error: 'Wrong password' });
  }
});

// Save config from admin
app.post('/api/admin/save', (req, res) => {
  try {
    fs.writeFileSync(DEFAULTS_PATH, JSON.stringify(req.body, null, 2));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Cannot save' });
  }
});

// Admin page
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// Main site
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => console.log("Running on " + PORT));
