const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.post('/api/admin/login', (req, res) => {
  const pass = (req.body && req.body.password) ? req.body.password : '';
  const correct = process.env.ADMIN_PASSWORD || 'admin123';
  if (pass === correct) {
    return res.json({ ok: true, token: 'ok' });
  }
  return res.status(401).json({ error: 'Wrong password' });
});

app.all('/api/admin/login', (req, res) => {
  const pass = (req.body && req.body.password) ? req.body.password : '';
  const correct = process.env.ADMIN_PASSWORD || 'admin123';
  if (pass === correct) {
    return res.json({ ok: true, token: 'ok' });
  }
  return res.status(401).json({ error: 'Wrong password' });
});

app.get('/api/config', (req, res) => {
  try {
    const data = fs.readFileSync(path.join(__dirname, 'defaults.json'), 'utf8');
    res.json(JSON.parse(data));
  } catch (e) {
    res.json({});
  }
});

app.get('/api/defaults', (req, res) => {
  try {
    const data = fs.readFileSync(path.join(__dirname, 'defaults.json'), 'utf8');
    res.json(JSON.parse(data));
  } catch (e) {
    res.json({});
  }
});

app.post('/api/admin/save', (req, res) => {
  try {
    fs.writeFileSync(path.join(__dirname, 'defaults.json'), JSON.stringify(req.body, null, 2));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'save fail' });
  }
});

app.use(express.static(__dirname));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log('Running on ' + PORT + ' - FINAL FIX READY');
});
