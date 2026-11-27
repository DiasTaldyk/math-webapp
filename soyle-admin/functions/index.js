// functions/index.js
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const crypto = require("crypto");

// admin.initializeApp() бір рет шақырылуы керек
if (!admin.apps.length) {
  admin.initializeApp();
}
const TELEGRAM_BOT_TOKEN = defineSecret('9057595641:AAEoYZJcv3FN3cq5u1hjl6r1x081XLjSvDU');


exports.bootstrapFirstTeacher = onCall(
  {
    cors: true,
    secrets: [TELEGRAM_BOT_TOKEN],
    region: "us-central1"
  },
  async (request) => {
    const initData = request.data?.initData;
    if (!initData || typeof initData !== "string") {
      throw new HttpsError("invalid-argument", "Telegram initData берілмеді.");
    }

    const params = new URLSearchParams(initData);
    const receivedHash = params.get("hash");
    const authDate = Number(params.get("auth_date"));

    if (!receivedHash || !authDate) {
      throw new HttpsError("unauthenticated", "Telegram деректері толық емес.");
    }

    // Уақыт тексеруі (24 сағат)
    const now = Math.floor(Date.now() / 1000);
    if (now - authDate > 86400 || authDate > now + 60) {
      throw new HttpsError("unauthenticated", "Telegram сессиясының уақыты өтіп кеткен.");
    }

    // Қолтаңбаны тексеру
    params.delete("hash");
    const checkString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");

    const token = TELEGRAM_BOT_TOKEN.value();
    if (!token) {
      throw new HttpsError("internal", "Telegram bot token конфигурацияланбаған.");
    }

    const secret = crypto
      .createHmac("sha256", "WebAppData")
      .update(token)
      .digest();
    const calculated = crypto
      .createHmac("sha256", secret)
      .update(checkString)
      .digest("hex");

    // Гексагональды форматты тексеру
    if (!/^[0-9a-f]{64}$/i.test(receivedHash)) {
      throw new HttpsError("unauthenticated", "Telegram қолтаңбасының форматы жарамсыз.");
    }

    const a = Buffer.from(calculated, "hex");
    const b = Buffer.from(receivedHash, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new HttpsError("unauthenticated", "Telegram қолтаңбасы жарамсыз.");
    }

    // Пайдаланушыны алу
    let user;
    try {
      user = JSON.parse(params.get("user") || "null");
    } catch {
      throw new HttpsError("unauthenticated", "Telegram user дерегі оқылмады.");
    }
    if (!user?.id) {
      throw new HttpsError("unauthenticated", "Telegram ID табылмады.");
    }

    const db = admin.firestore();
    const teachers = db.collection("teachers");

    // teachers коллекциясында мұғалім бар-жоғын тексеру
    const anyTeacher = await teachers.limit(1).get();
    if (!anyTeacher.empty) {
      throw new HttpsError(
        "already-exists",
        "teachers коллекциясында мұғалім бар. Алғашқы админ тіркелген."
      );
    }

    const id = String(user.id);
    const ref = teachers.doc(id);

    await db.runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      if (doc.exists) {
        throw new HttpsError("already-exists", "Бұл Telegram ID бұрын тіркелген.");
      }
      tx.set(ref, {
        telegramId: id,
        name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "Басты админ",
        username: user.username || "",
        role: "admin",
        isSuperAdmin: true,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
    });

    return {
      success: true,
      telegramId: id,
      message: `Басты админ тіркелді. Telegram ID: ${id}`
    };
  }
);
