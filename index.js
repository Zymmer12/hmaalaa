const express = require("express");
const bodyParser = require("body-parser");
const axios = require("axios");
const crypto = require("crypto");

const app = express();
app.use(bodyParser.json());

const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;
const OWNER_USER_ID = process.env.OWNER_USER_ID;

if (!CHANNEL_ACCESS_TOKEN || !CHANNEL_SECRET) {
  console.error("Please set LINE_CHANNEL_ACCESS_TOKEN and LINE_CHANNEL_SECRET in env");
  process.exit(1);
}

// ----- Helper: Verify signature -----
function verifySignature(req) {
  const signature = req.get("x-line-signature");
  const body = JSON.stringify(req.body);
  const hmac = crypto.createHmac("sha256", CHANNEL_SECRET).update(body).digest("base64");
  return signature === hmac;
}

// ----- Webhook endpoint -----
app.post("/webhook", async (req, res) => {
  if (!verifySignature(req)) {
    console.warn("Invalid signature");
    return res.status(401).send("Invalid signature");
  }

  const events = req.body.events;

  for (const ev of events) {
    try {
      if (ev.type === "message" && ev.message.type === "text") {
        const replyToken = ev.replyToken;
        const userText = ev.message.text;

        await axios.post(
          "https://api.line.me/v2/bot/message/reply",
          {
            replyToken: replyToken,
            messages: [{ type: "text", text: `คุณพิมพ์ว่า: ${userText}` }]
          },
          {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`,
            },
          }
        );
      }

      if (ev.source && ev.source.userId) {
        console.log("UserId:", ev.source.userId);
      }
    } catch (err) {
      console.error("Error processing event:", err.response ? err.response.data : err.message);
    }
  }

  res.sendStatus(200);
});

// ----- /notify endpoint -----
app.get("/notify", async (req, res) => {
  try {
    const message = req.query.message || "มีคนสแกน QR!";
    const timestamp = new Date().toISOString();

    await axios.post(
      "https://api.line.me/v2/bot/message/push",
      {
        to: OWNER_USER_ID,
        messages: [{ type: "text", text: `[${timestamp}] ${message}` }]
      },
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`,
        },
      }
    );

    res.send(`Notified owner: ${message}`);
  } catch (err) {
    console.error("Notify error:", err.response ? err.response.data : err.message);
    res.status(500).send("Failed to notify");
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
