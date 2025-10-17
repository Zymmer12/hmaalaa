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

      // แจ้งร้านว่ามีคนจอง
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

    // ---- ร้านกดเสร็จสิ้นคิว ----
    app.post("/store/next", async (req, res) => {
      const finishedIndex = currentIndex;

      if (!queue[finishedIndex]) return res.status(400).send("No active queue");

      const finishedCustomer = queue[finishedIndex];

      // แจ้งลูกค้า finished / ถึงคิว
      const nextIndex = (currentIndex + 1) % MAX_QUEUE;
      const nextCustomer = queue[nextIndex];

      // แจ้งลูกค้าใหม่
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

      // ล้างคิวที่เสร็จแล้ว
      queue[finishedIndex] = null;
      currentIndex = nextIndex;

      res.send({ nextQueueIndex: currentIndex+1 });
    });

    // ---- ดูคิวลูกค้า ----
    app.get("/customer/queue", (req, res) => res.json(queue));

    // ---- ดูคิวร้าน ----
    app.get("/store/queue", (req, res) => res.json(queue));