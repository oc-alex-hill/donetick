const express = require('express');
const QRCode = require('qrcode');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const DONETICK_URL = process.env.DONETICK_URL || 'http://donetick:2021';
const SECRET_KEY = process.env.SECRET_KEY || '';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// ─── Complete a chore (called when QR code is scanned) ───────────────────────
app.get('/complete', async (req, res) => {
  const { chore, user } = req.query;

  if (!chore || !user) {
    return res.status(400).send(resultPage('❌ Missing chore or user parameter', false));
  }

  try {
    const response = await fetch(
      `${DONETICK_URL}/eapi/v1/chore/${chore}/complete?completedBy=${user}`,
      {
        method: 'POST',
        headers: {
          'secretkey': SECRET_KEY,
          'Content-Type': 'application/json',
        }
      }
    );

    if (response.ok) {
      res.send(resultPage('✅ Chore Completed!', true));
    } else {
      const err = await response.text();
      res.status(500).send(resultPage(`❌ Error: ${err}`, false));
    }
  } catch (err) {
    res.status(500).send(resultPage(`❌ Server error: ${err.message}`, false));
  }
});

// ─── Fetch circle members from Donetick ──────────────────────────────────────
app.get('/api/members', async (req, res) => {
  try {
    const response = await fetch(`${DONETICK_URL}/eapi/v1/circle/members`, {
      headers: { 'secretkey': SECRET_KEY }
    });
    const data = await response.json();
    console.log('Members raw response:', JSON.stringify(data).slice(0, 300));

    // Normalize: could be array, { res: [] }, { data: [] }, { members: [] }
    const members = Array.isArray(data) ? data
      : Array.isArray(data.res) ? data.res
      : Array.isArray(data.data) ? data.data
      : Array.isArray(data.members) ? data.members
      : [];

    res.json(members);
  } catch (err) {
    console.error('Members error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Fetch chores from Donetick ───────────────────────────────────────────────
app.get('/api/chores', async (req, res) => {
  try {
    const response = await fetch(`${DONETICK_URL}/eapi/v1/chore`, {
      headers: { 'secretkey': SECRET_KEY }
    });
    const data = await response.json();
    console.log('Chores raw response:', JSON.stringify(data).slice(0, 300));

    // Normalize: could be array, { res: [] }, { data: [] }, { chores: [] }
    const chores = Array.isArray(data) ? data
      : Array.isArray(data.res) ? data.res
      : Array.isArray(data.data) ? data.data
      : Array.isArray(data.chores) ? data.chores
      : [];

    res.json(chores);
  } catch (err) {
    console.error('Chores error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Generate a single QR code as PNG data URL ───────────────────────────────
app.get('/api/qr', async (req, res) => {
  const { chore, user } = req.query;
  const url = `${BASE_URL}/complete?chore=${chore}&user=${user}`;
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      width: 300,
      margin: 2,
      color: { dark: '#1a1a2e', light: '#ffffff' }
    });
    res.json({ qr: dataUrl, url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Simple result page shown after scanning ─────────────────────────────────
function resultPage(message, success) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Donetick</title>
  <style>
    body { font-family: sans-serif; display: flex; align-items: center; justify-content: center;
           min-height: 100vh; margin: 0; background: ${success ? '#f0fdf4' : '#fef2f2'}; }
    .card { text-align: center; padding: 2rem; border-radius: 1rem;
            background: white; box-shadow: 0 4px 20px rgba(0,0,0,0.1); max-width: 300px; }
    h1 { font-size: 1.5rem; color: ${success ? '#16a34a' : '#dc2626'}; }
    p { color: #666; font-size: 0.9rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${message}</h1>
    <p>${success ? 'Great job! The chore has been marked complete.' : 'Something went wrong. Please try again.'}</p>
  </div>
</body>
</html>`;
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Donetick QR server running on port ${PORT}`));
