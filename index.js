// ==========================
// Dependencies
// ==========================
const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');
const axios = require('axios');
const QRCode = require('qrcode');
const sqlite3 = require('sqlite3').verbose();

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==========================
// Config
// ==========================
const PORT = process.env.PORT || 5000;
const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;

// ==========================
// Database (SQLite)
// ==========================
const db = new sqlite3.Database('./queue.db');

// ตารางร้าน
db.run(`
  CREATE TABLE IF NOT EXISTS stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    lineUserId TEXT NOT NULL
  )
`);

// ตารางคิว
db.run(`
  CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    storeId INTEGER NOT NULL,
    name TEXT NOT NULL,
    userId TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(storeId) REFERENCES stores(id)
  )
`);

// ==========================
// Helper: Verify LINE Signature
// ==========================
function verifyLineSignature(body, signature) {
  if (!CHANNEL_SECRET) return false;
  const hash = crypto
    .createHmac('SHA256', CHANNEL_SECRET)
    .update(body)
    .digest('base64');
  return hash === signature;
}

// ==========================
// Landing Page
// ==========================
app.get("/", (req, res) => {
  res.send(`
    <h1>ระบบจองคิว คิวหม่าล่า</h1>
    <ul>
      <li><a href="/customer.html">ลูกค้า</a></li>
      <li><a href="/store.html">ร้าน</a></li>
    </ul>
  `);
});

// ==========================
// LINE Webhook Endpoint
// ==========================
app.post('/line-webhook', async (req, res) => {
  const signature = req.get('x-line-signature');
  const body = JSON.stringify(req.body);

  if (!verifyLineSignature(body, signature)) {
    console.warn('Invalid LINE signature');
    return res.status(401).send('Unauthorized');
  }

  res.sendStatus(200); // ตอบกลับ LINE ทันที

  const events = req.body.events || [];
  for (const event of events) {
    if (event.type === 'message' && event.message.type === 'text') {
      const userMessage = event.message.text;
      const replyText = `สวัสดี! คลิก link เพื่อจองคิว: ${req.protocol}://${req.get('host')}/qrcode/${event.source.userId}`;

      try {
        await axios.post(
          'https://api.line.me/v2/bot/message/reply',
          {
            replyToken: event.replyToken,
            messages: [{ type: 'text', text: replyText }]
          },
          { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
        );
      } catch (err) {
        console.error('LINE reply error:', err.message);
      }
    }
  }
});

// ==========================
// QR Code Endpoint
// ==========================
app.get('/qrcode/:userId', async (req, res) => {
  const { userId } = req.params;
  const url = `${req.protocol}://${req.get('host')}/customer.html?userId=${userId}`;
  try {
    const qr = await QRCode.toDataURL(url);
    res.send(`<h2>สแกน QR นี้เพื่อจองคิว</h2><img src="${qr}" />`);
  } catch (err) {
    res.status(500).send("Error generating QR code");
  }
});

// ==========================
// Customer Booking
// ==========================
app.post("/customer/book", async (req, res) => {
  const { name, userId, storeId } = req.body;
  if (!name || !userId || !storeId) return res.status(400).send("Missing data");

  db.run(
    `INSERT INTO queue (storeId, name, userId) VALUES (?, ?, ?)`,
    [storeId, name, userId],
    function(err) {
      if (err) return res.status(500).send("Database error");

      const queueNumber = this.lastID;

      // แจ้งร้านผ่าน LINE
      db.get("SELECT lineUserId FROM stores WHERE id = ?", [storeId], async (err, row) => {
        if (row && row.lineUserId) {
          try {
            await axios.post(
              "https://api.line.me/v2/bot/message/push",
              {
                to: row.lineUserId,
                messages: [
                  { type: "text", text: `ลูกค้า ${name} จองคิว #${queueNumber}` }
                ]
              },
              { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
            );
          } catch (err) { console.error("LINE push error:", err.message); }
        }
      });

      res.send({ queueNumber });
    }
  );
});

// ==========================
// Store Next Queue
// ==========================
app.post("/store/next", async (req, res) => {
  const { storeId } = req.body;
  if (!storeId) return res.status(400).send("Missing storeId");

  // ดึงคิวที่เก่าที่สุดของร้านนี้
  db.get("SELECT * FROM queue WHERE storeId = ? ORDER BY id ASC LIMIT 1", [storeId], async (err, row) => {
    if (err) return res.status(500).send("Database error");
    if (!row) return res.json({ nextQueueId: null });

    // แจ้งลูกค้า
    try {
      await axios.post(
        "https://api.line.me/v2/bot/message/push",
        {
          to: row.userId,
          messages: [{ type: "text", text: `คิวของคุณถึงแล้ว! โปรดมาที่ร้าน.` }]
        },
        { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
      );
    } catch (err) { console.error(err.message); }

    // ลบคิวที่เสร็จแล้ว
    db.run("DELETE FROM queue WHERE id = ?", [row.id], (err) => {
      if (err) console.error(err.message);
      res.json({ nextQueueId: row.id });
    });
  });
});

// ==========================
// View Queues
// ==========================
app.get("/customer/queue", (req, res) => {
  const storeId = req.query.storeId;
  if (!storeId) return res.status(400).send("Missing storeId");

  db.all("SELECT * FROM queue WHERE storeId = ? ORDER BY id ASC", [storeId], (err, rows) => {
    if (err) return res.status(500).send("Database error");
    res.json(rows);
  });
});

app.get("/store/queue", (req, res) => {
  const storeId = req.query.storeId;
  if (!storeId) return res.status(400).send("Missing storeId");

  db.all("SELECT * FROM queue WHERE storeId = ? ORDER BY id ASC", [storeId], (err, rows) => {
    if (err) return res.status(500).send("Database error");
    res.json(rows);
  });
});

// ==========================
// Get all stores
// ==========================
app.get("/stores", (req, res) => {
  db.all("SELECT * FROM stores ORDER BY id ASC", [], (err, rows) => {
    if (err) return res.status(500).send("Database error");
    res.json(rows);
  });
});

// ==========================
// Start Server
// ==========================
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
