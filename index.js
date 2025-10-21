const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');
const axios = require('axios');
const QRCode = require('qrcode');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 5000;
const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;
const STORE_USER_ID = process.env.OWNER_USER_ID;

// --------- Queue System Global ---------
const MAX_QUEUE = 10;
let queue = Array(MAX_QUEUE).fill(null);
let currentIndex = 0;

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
app.post('/line-webhook', (req, res) => {
  const signature = req.get('x-line-signature');
  const body = JSON.stringify(req.body);

  if (!verifyLineSignature(body, signature)) {
    console.warn('Invalid LINE signature');
    return res.status(401).send('Unauthorized');
  }

  res.sendStatus(200);

  // --- handle events if needed ---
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
  const { name, userId } = req.body;
  if (!name || !userId) return res.status(400).send("Missing data");

  let index = queue.findIndex(q => q === null);
  if (index === -1) index = 0;

  queue[index] = { name, userId };

  // แจ้งร้าน
  try {
    await axios.post(
      "https://api.line.me/v2/bot/message/push",
      {
        to: STORE_USER_ID,
        messages: [
          { type: "text", text: `ลูกค้า ${name} จองคิว #${index+1}` }
        ]
      },
      { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
    );
  } catch (err) {
    console.error("LINE push error:", err.message);
  }

  res.send({ queueNumber: index+1 });
});

// ==========================
// Store Next Queue
// ==========================
app.post("/store/next", async (req, res) => {
  const finishedIndex = currentIndex;
  if (!queue[finishedIndex]) return res.status(400).send("No active queue");

  const nextIndex = (currentIndex + 1) % MAX_QUEUE;
  const nextCustomer = queue[nextIndex];

  if (nextCustomer) {
    try {
      await axios.post(
        "https://api.line.me/v2/bot/message/push",
        {
          to: nextCustomer.userId,
          messages: [
            { type: "text", text: `คิวของคุณถึงแล้ว! โปรดมาที่ร้าน.` }
          ]
        },
        { headers: { Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}` } }
      );
    } catch (err) { console.error(err.message); }
  }

  queue[finishedIndex] = null;
  currentIndex = nextIndex;

  res.send({ nextQueueIndex: currentIndex+1 });
});

// ==========================
// View Queues
// ==========================
app.get("/customer/queue", (req, res) => res.json(queue));
app.get("/store/queue", (req, res) => res.json(queue));

// ==========================
// Start Server
// ==========================
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
