// ==========================
// Dependencies
// ==========================
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const axios = require('axios');
const path = require('path');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 5000;
const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

// ==========================
// Database
// ==========================
const db = new sqlite3.Database('./queue.db');

// ตารางร้าน
db.run(`
  CREATE TABLE IF NOT EXISTS stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    lineUserId TEXT
  )
`);

// ตารางผู้ใช้
db.run(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT UNIQUE NOT NULL,
    storeId INTEGER NOT NULL,
    FOREIGN KEY(storeId) REFERENCES stores(id)
  )
`);

// ตารางคิว
db.run(`
  CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    storeId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(storeId) REFERENCES stores(id)
  )
`);

// ==========================
// Landing Page
// ==========================
app.get('/', (req, res) => {
  res.send(`
    <h1>ระบบจองคิว</h1>
    <ul>
      <li><a href="/customer.html">ลูกค้า</a></li>
      <li><a href="/store.html">ร้าน</a></li>
    </ul>
  `);
});

// ==========================
// LINE Webhook
// ==========================
app.post('/line-webhook', (req, res) => {
  res.sendStatus(200); // ตอบ LINE ทันที

  const events = req.body.events || [];
  (async () => {
    for (const event of events) {
      const userId = event.source.userId;

      // ถ้า follow ให้บันทึก userId และ storeId เริ่มต้น (1) หรือ map จริง
      if (event.type === 'follow') {
        const storeId = 1; // ถ้า multi-store ต้อง map ให้ถูก
        db.run(`INSERT OR IGNORE INTO users (userId, storeId) VALUES (?, ?)`, [userId, storeId]);

        try {
          await axios.post(
            'https://api.line.me/v2/bot/message/push',
            {
              to: userId,
              messages: [
                { type: 'text', text: 'สวัสดี! คลิกเพื่อจองคิว: https://hmaalaa.vercel.app/customer.html' }
              ]
            },
            { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
          );
        } catch (err) { console.error(err.message); }
      }

      // ตอบข้อความปกติด้วย link จอง
      if (event.type === 'message' && event.message.type === 'text') {
        try {
          await axios.post(
            'https://api.line.me/v2/bot/message/reply',
            {
              replyToken: event.replyToken,
              messages: [
                { type: 'text', text: 'สวัสดี! คลิกเพื่อจองคิว: https://hmaalaa.vercel.app/customer.html' }
              ]
            },
            { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
          );
        } catch (err) { console.error(err.message); }
      }
    }
  })();
});

// ==========================
// ดึงร้านทั้งหมด
// ==========================
app.get('/stores', (req, res) => {
  db.all("SELECT * FROM stores", [], (err, rows) => {
    if (err) return res.status(500).send("Database error");
    res.json(rows);
  });
});

// ==========================
// Customer Booking
// ==========================
app.post("/customer/book", (req, res) => {
  const { storeId, userId } = req.body;
  if (!storeId || !userId) return res.status(400).send("Missing data");

  db.run(
    `INSERT INTO queue (storeId, userId) VALUES (?, ?)`,
    [storeId, userId],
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
                  { type: "text", text: `มีลูกค้าใหม่จองคิว #${queueNumber}` }
                ]
              },
              { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
            );
          } catch (err) { console.error(err.message); }
        }
      });

      res.json({ queueNumber });
    }
  );
});

// ==========================
// Store Next Queue
// ==========================
app.post("/store/next", (req, res) => {
  const { storeId } = req.body;
  if (!storeId) return res.status(400).send("Missing storeId");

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
// ดึงคิวของร้าน
// ==========================
app.get("/customer/queue", (req, res) => {
  const { storeId } = req.query;
  db.all("SELECT * FROM queue WHERE storeId = ? ORDER BY id ASC", [storeId], (err, rows) => {
    if (err) return res.status(500).send("Database error");
    res.json(rows);
  });
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
