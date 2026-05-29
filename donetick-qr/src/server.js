const express = require('express');
const QRCode = require('qrcode');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

const DONETICK_URL = process.env.DONETICK_URL || 'http://donetick:2021';
const SECRET_KEY = process.env.SECRET_KEY || '';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const PUSHOVER_USER_KEY = process.env.PUSHOVER_USER_KEY || '';
const PUSHOVER_APP_TOKEN = process.env.PUSHOVER_APP_TOKEN || '';
const PUSHOVER_CALLBACK_URL = process.env.PUSHOVER_CALLBACK_URL || `${BASE_URL}/pushover-callback`;

// ─── In-memory store for pending approvals ───────────────────────────────────
// { [receiptId]: { choreId, userId, choreName, userName, timestamp } }
const pendingApprovals = {};

// ─── Complete a chore directly (no approval) ─────────────────────────────────
app.get('/complete', async (req, res) => {
  const { chore, user } = req.query;

  if (!chore || !user) {
    return res.status(400).send(resultPage('❌ Missing chore or user parameter', 'error'));
  }

  try {
    const response = await fetch(
      `${DONETICK_URL}/eapi/v1/chore/${chore}/complete?completedBy=${user}`,
      {
        method: 'POST',
        headers: { 'secretkey': SECRET_KEY, 'Content-Type': 'application/json' }
      }
    );

    if (response.ok) {
      res.send(resultPage('✅ Chore Completed!', 'success'));
    } else {
      const err = await response.text();
      res.status(500).send(resultPage(`❌ Error: ${err}`, 'error'));
    }
  } catch (err) {
    res.status(500).send(resultPage(`❌ Server error: ${err.message}`, 'error'));
  }
});

// ─── Request approval (sends Pushover notification) ──────────────────────────
app.get('/approve-request', async (req, res) => {
  const { chore, user, choreName, userName } = req.query;

  if (!chore || !user) {
    return res.status(400).send(resultPage('❌ Missing chore or user parameter', 'error'));
  }

  const displayChore = choreName || `Chore #${chore}`;
  const displayUser = userName || `User #${user}`;

  try {
    // Send Pushover notification with approve/deny callback
    const pushoverRes = await fetch('https://api.pushover.net/1/messages.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: PUSHOVER_APP_TOKEN,
        user: PUSHOVER_USER_KEY,
        title: '🧹 Chore Approval Required',
        message: `${displayUser} wants to mark "${displayChore}" as complete.`,
        priority: 1,                          // high priority, bypasses quiet hours
        expire: 3600,                         // notification expires after 1 hour
        retry: 60,                            // retry every 60s until acknowledged
        callback: PUSHOVER_CALLBACK_URL,      // Pushover POSTs here on action
        // Action buttons
        url: `${BASE_URL}/approve?chore=${chore}&user=${user}&choreName=${encodeURIComponent(displayChore)}&userName=${encodeURIComponent(displayUser)}`,
        url_title: '✅ Approve',
      })
    });

    const pushoverData = await pushoverRes.json();
    console.log('Pushover response:', pushoverData);

    if (pushoverData.status === 1) {
      // Store pending approval keyed by receipt
      pendingApprovals[pushoverData.receipt] = {
        choreId: chore,
        userId: user,
        choreName: displayChore,
        userName: displayUser,
        timestamp: Date.now()
      };

      res.send(resultPage(
        '⏳ Approval Requested',
        'pending',
        `Your request to complete "<strong>${displayChore}</strong>" has been sent for approval. You'll be notified once it's reviewed.`
      ));
    } else {
      throw new Error(pushoverData.errors?.join(', ') || 'Pushover error');
    }
  } catch (err) {
    console.error('Pushover error:', err.message);
    res.status(500).send(resultPage(`❌ Failed to send notification: ${err.message}`, 'error'));
  }
});

// ─── Admin taps Approve in Pushover (direct URL button) ──────────────────────
app.get('/approve', async (req, res) => {
  const { chore, user, choreName, userName } = req.query;

  if (!chore || !user) {
    return res.status(400).send(resultPage('❌ Missing parameters', 'error'));
  }

  try {
    const response = await fetch(
      `${DONETICK_URL}/eapi/v1/chore/${chore}/complete?completedBy=${user}`,
      {
        method: 'POST',
        headers: { 'secretkey': SECRET_KEY, 'Content-Type': 'application/json' }
      }
    );

    if (response.ok) {
      console.log(`✅ Approved: ${choreName} for ${userName}`);
      res.send(resultPage(`✅ Approved!`, 'success', `"${choreName || `Chore #${chore}`}" has been marked complete for ${userName || `User #${user}`}.`));
    } else {
      const err = await response.text();
      res.status(500).send(resultPage(`❌ Error completing chore: ${err}`, 'error'));
    }
  } catch (err) {
    res.status(500).send(resultPage(`❌ Server error: ${err.message}`, 'error'));
  }
});

// ─── Pushover callback (called by Pushover servers on receipt acknowledgement) 
app.post('/pushover-callback', express.urlencoded({ extended: true }), (req, res) => {
  console.log('Pushover callback received:', req.body);
  // Acknowledge receipt to Pushover
  res.sendStatus(200);
});

// ─── Deny endpoint (called manually or via future Pushover action) ────────────
app.get('/deny', (req, res) => {
  const { choreName, userName } = req.query;
  res.send(resultPage(
    '❌ Request Denied',
    'error',
    `The request to complete "${choreName || 'this chore'}" by ${userName || 'this user'} was denied.`
  ));
});

// ─── Fetch circle members from Donetick ──────────────────────────────────────
app.get('/api/members', async (req, res) => {
  try {
    const response = await fetch(`${DONETICK_URL}/eapi/v1/circle/members`, {
      headers: { 'secretkey': SECRET_KEY }
    });
    const data = await response.json();
    console.log('Members raw response:', JSON.stringify(data).slice(0, 300));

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
  const { chore, user, type, choreName, userName } = req.query;

  // type=approval generates a QR for approval flow, type=direct for immediate completion
  const url = type === 'approval'
    ? `${BASE_URL}/approve-request?chore=${chore}&user=${user}&choreName=${encodeURIComponent(choreName || '')}&userName=${encodeURIComponent(userName || '')}`
    : `${BASE_URL}/complete?chore=${chore}&user=${user}`;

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

// ─── Result page ──────────────────────────────────────────────────────────────
function resultPage(title, type = 'success', body = '') {
  const themes = {
    success: { bg: '#f0fdf4', color: '#16a34a', icon: '✅' },
    error:   { bg: '#fef2f2', color: '#dc2626', icon: '❌' },
    pending: { bg: '#fffbeb', color: '#d97706', icon: '⏳' },
  };
  const t = themes[type] || themes.success;
  const defaultBody = type === 'success' ? 'Great job! The chore has been marked complete.'
    : type === 'pending' ? 'Waiting for admin approval.'
    : 'Something went wrong. Please try again.';

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Donetick</title>
  <style>
    body { font-family: sans-serif; display: flex; align-items: center; justify-content: center;
           min-height: 100vh; margin: 0; background: ${t.bg}; }
    .card { text-align: center; padding: 2rem; border-radius: 1rem;
            background: white; box-shadow: 0 4px 20px rgba(0,0,0,0.1); max-width: 320px; }
    .icon { font-size: 3rem; margin-bottom: 0.5rem; }
    h1 { font-size: 1.4rem; color: ${t.color}; margin-bottom: 0.5rem; }
    p { color: #666; font-size: 0.88rem; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${t.icon}</div>
    <h1>${title}</h1>
    <p>${body || defaultBody}</p>
  </div>
</body>
</html>`;
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Donetick QR server running on port ${PORT}`));

