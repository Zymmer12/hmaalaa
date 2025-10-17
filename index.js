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

const PORT = process.env.PORT || 5000;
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

  // ---- คิวระบบวน 10 ลำดับ ----
  const MAX_QUEUE = 10;
  let queue = Array(MAX_QUEUE).fill(null); // [ {name, userId} ... ]
  let currentIndex = 0; // คิวที่ active

  app.use(express.static("public"));

  // ---- ลูกค้าจองคิว ----
  app.post("/customer/book", async (req, res) => {
    const { name, userId } = req.body;
    if (!name || !userId) return res.status(400).send("Missing data");

    // หาลำดับว่าง
    let index = queue.findIndex(q => q === null);
    if (index === -1) index = 0; // ถ้าเต็มวนกลับ

    queue[index] = { name, userId };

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
