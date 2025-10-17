const express = require('express');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const cors = require('cors');
const fetch = require('node-fetch');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const LINE_CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;

// ==========================
// Helper: Verify LINE Signature
// ==========================
function verifyLineSignature(body, signature) {
  if (!LINE_CHANNEL_SECRET) return false;
  const hash = crypto
    .createHmac('SHA256', LINE_CHANNEL_SECRET)
    .update(body)
    .digest('base64');
  return hash === signature;
}

// ==========================
// LINE Webhook Endpoint
// ==========================
app.post('/line-webhook', (req, res) => {
  // Verify signature for security
  const signature = req.get('x-line-signature');
  const body = JSON.stringify(req.body);
  
  if (!verifyLineSignature(body, signature)) {
    console.warn('Invalid LINE signature');
    return res.status(401).send('Unauthorized');
  }

  // ตอบ 200 OK ทันที
  res.sendStatus(200);

  // process payload หลังจากตอบ 200 แล้ว
  const events = req.body.events || [];
  events.forEach(event => {
    if (event.type === 'message' && event.message.type === 'text') {
      const replyToken = event.replyToken;
      fetch('https://api.line.me/v2/bot/message/reply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`
        },
        body: JSON.stringify({
          replyToken: replyToken,
          messages: [{ type: 'text', text: `คุณส่งข้อความ: ${event.message.text}` }]
        })
      }).catch(err => console.error('LINE reply error:', err));
    }
  });
});

// SQLite Setup
// ==========================
const db = new sqlite3.Database('./queue.db');
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
});

// ==========================
// API: place booking
// ==========================
app.post('/api/book', (req, res) => {
  const { number } = req.body;
  if (!number || number < 1 || number > 10)
    return res.status(400).json({ error: 'เลขต้อง 1–10' });

  db.get('SELECT * FROM queue WHERE number = ?', [number], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (row) return res.json({ error: 'หมายเลขนี้มีคนจองแล้ว' });

    db.run('INSERT INTO queue (number) VALUES (?)', [number], function (err2) {
      if (err2) return res.status(500).json({ error: err2.message });
      res.json({ success: true, number });
    });
  });
});

// ==========================
// API: get queue
// ==========================
app.get('/api/queue', (req, res) => {
  db.all('SELECT number FROM queue ORDER BY id ASC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ queue: rows || [] });
  });
});

// ==========================
// API: complete current (shop)
// ==========================
app.post('/api/complete', (req, res) => {
  db.get('SELECT * FROM queue ORDER BY id ASC LIMIT 1', (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.json({ error: 'ไม่มีคิว' });

    db.run('DELETE FROM queue WHERE id = ?', [row.id], (err2) => {
      if (err2) return res.status(500).json({ error: err2.message });
      res.json({ success: true, completed: row.number });
    });
  });
});

// ==========================
// Start server
// ==========================
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
