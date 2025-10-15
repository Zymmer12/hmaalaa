const express = require("express");
const bodyParser = require("body-parser");
const axios = require("axios");
const crypto = require("crypto");

const app = express();
app.use(bodyParser.json());

// อ่านค่าจาก environment variables (ตั้งใน Replit / host ของคุณ)
const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN; // required
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET; // required
const OWNER_USER_ID = process.env.OWNER_USER_ID; // userId ของคุณ (ใครจะรับแจ้งเตือน)

if (!CHANNEL_ACCESS_TOKEN || !CHANNEL_SECRET) {
  console.error("Please set LINE_CHANNEL_ACCESS_TOKEN and LINE_CHANNEL_SECRET in env");
  process.exit(1);
}

// ----- helper: verify signature -----
function verifySignature(req) {
  const signature = req.get("x-line-signature");
  const body = JSON.stringify(req.body);
  const hmac = crypto.createHmac("sha256", CHANNEL_SECRET).update(body).digest("base64");
  return signature === hmac;
}

// ----- webhook endpoint: LINE จะ POST events มาที่นี่ -----
app.post("/webhook", async (req, res) => {
  // verify signature
  if (!verifySignature(req)) {
    console.warn("Invalid signature");
    return res.status(401).send("Invalid signature");
  }

  const events = req.body.events;
  console.log("Received events:", JSON.stringify(events, null, 2));

  // process events (reply when user sends text)
  for (const ev of events) {
    try {
      if (ev.type === "message" && ev.message.type === "text") {
        const replyToken = ev.replyToken;
        const userText = ev.message.text;

        // ตัวอย่าง: ตอบกลับข้อความที่ผู้ใช้ส่งมา
        await axios.post(
          "https://api.line.me/v2/bot/message/reply",
          {
            replyToken: replyToken,
            messages: [
              { type: "text", text: `คุณพิมพ์ว่า: ${userText}` },
            ],
          },
          {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`,
            },
          }
        );
      }

      // ถ้าต้องการเก็บ userId ของผู้ส่งไว้ (ev.source.userId)
      if (ev.source && ev.source.userId) {
        console.log("UserId:", ev.source.userId);
      }
    } catch (err) {
      console.error("Error processing event:", err.response ? err.response.data : err.message);
    }
  }

  // reply 200 to LINE
  res.sendStatus(200);
});

// ----- /notify endpoint: เรียกโดย QR หรือ browser เพื่อให้ bot ส่ง push ไปยัง OWNER_USER_ID -----
app.get("/notify", async (req, res) => {
  try {
    const message = req.query.message || "มีคนสแกน QR หรือคลิก notify!";
    const timestamp = new Date().toISOString();

    // ส่ง push message ไปยัง OWNER_USER_ID (ต้องให้ OWNER_USER_ID อยู่ใน env)
    if (!process.env.OWNER_USER_ID) {
      console.warn("OWNER_USER_ID not set; cannot push");
      return res.status(400).send("OWNER_USER_ID not set in env");
    }

    await axios.post(
      "https://api.line.me/v2/bot/message/push",
      {
        to: process.env.OWNER_USER_ID,
        messages: [
          { type: "text", text: `[${timestamp}] ${message}` }
        ],
      },
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`,
        },
      }
    );

    return res.send(`Notified owner: ${message}`);
  } catch (err) {
    console.error("Notify error:", err.response ? err.response.data : err.message);
    return res.status(500).send("Failed to notify");
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));

