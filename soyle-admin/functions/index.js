const crypto = require('crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();
const db = getFirestore();
const BOT_TOKEN = defineSecret('9057595641:AAEoYZJcv3FN3cq5u1hjl6r1x081XLjSvDU');
const REGION = 'us-central1';

function verifyTelegramInitData(initData, botToken) {
  if (typeof initData !== 'string' || !initData || initData.length > 10000) {
    throw new HttpsError('unauthenticated', 'Telegram авторизация деректері жоқ.');
  }
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) {
    throw new HttpsError('unauthenticated', 'Telegram қолтаңбасы табылмады.');
  }
  params.delete('hash');
  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(checkString).digest();
  const suppliedHash = Buffer.from(receivedHash, 'hex');
  if (suppliedHash.length !== calculatedHash.length || !crypto.timingSafeEqual(suppliedHash, calculatedHash)) {
    throw new HttpsError('unauthenticated', 'Telegram қолтаңбасы дұрыс емес.');
  }
  const authDate = Number(params.get('auth_date'));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > now + 60 || now - authDate > 86400) {
    throw new HttpsError('unauthenticated', 'Telegram авторизациясының уақыты өтіп кеткен. Қайта ашыңыз.');
  }
  let user;
  try { user = JSON.parse(params.get('user') || 'null'); }
  catch (_) { throw new HttpsError('unauthenticated', 'Telegram пайдаланушы деректері оқылмады.'); }
  if (!user || !Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0) {
    throw new HttpsError('unauthenticated', 'Telegram пайдаланушы ID-і жарамсыз.');
  }
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
    || user.username || `Telegram ${user.id}`;
  return { id: String(user.id), name: name.slice(0, 120), username: user.username || null };
}

exports.telegramLogin = onCall({ region: REGION, secrets: [BOT_TOKEN], cors: true }, async (request) => {
  const telegramUser = verifyTelegramInitData(request.data?.initData, BOT_TOKEN.value());
  const teacherRef = db.collection('teachers').doc(telegramUser.id);
  const studentRef = db.collection('students').doc(telegramUser.id);
  const teacherSnap = await teacherRef.get();

  if (teacherSnap.exists) {
    const teacher = teacherSnap.data() || {};
    const token = await getAuth().createCustomToken(telegramUser.id, { role: 'teacher' });
    return { state: 'active', role: 'teacher', name: teacher.name || telegramUser.name, customToken: token };
  }

  let studentData;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(studentRef);
    if (!snap.exists) {
      studentData = {
        telegramId: telegramUser.id,
        name: telegramUser.name,
        username: telegramUser.username,
        approvalStatus: 'pending', // pending | active | rejected
        accessStatus: 'allowed',   // allowed | blocked
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      };
      tx.create(studentRef, studentData);
    } else {
      studentData = snap.data();
      // Мұғалім қойған атты Telegram-нан келген атпен автоматты алмастырмаймыз.
      tx.update(studentRef, {
        username: telegramUser.username,
        lastSeenAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }
  });
  const fresh = await studentRef.get();
  studentData = fresh.data() || studentData;
  if (studentData.approvalStatus === 'rejected') return { state: 'rejected' };
  if (studentData.approvalStatus !== 'active') return { state: 'pending' };
  if (studentData.accessStatus === 'blocked') return { state: 'blocked' };

  const token = await getAuth().createCustomToken(telegramUser.id, { role: 'student' });
  return { state: 'active', role: 'student', name: studentData.name || telegramUser.name, customToken: token };
});

async function requireTeacher(request) {
  if (!request.auth || request.auth.token.role !== 'teacher') {
    throw new HttpsError('permission-denied', 'Бұл әрекет тек мұғалімге қолжетімді.');
  }
  const teacherSnap = await db.collection('teachers').doc(request.auth.uid).get();
  if (!teacherSnap.exists) throw new HttpsError('permission-denied', 'Мұғалім рұқсаты жойылған.');
  return request.auth.uid;
}

exports.teacherSetStudentState = onCall({ region: REGION }, async (request) => {
  await requireTeacher(request);
  const studentId = String(request.data?.studentId || '');
  const action = String(request.data?.action || '');
  if (!/^\d{1,20}$/.test(studentId)) throw new HttpsError('invalid-argument', 'Оқушы ID-і жарамсыз.');
  const ref = db.collection('students').doc(studentId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Оқушы табылмады.');

  let patch;
  if (action === 'approve') patch = { approvalStatus: 'active', accessStatus: 'allowed' };
  else if (action === 'reject') patch = { approvalStatus: 'rejected', accessStatus: 'blocked' };
  else if (action === 'block') patch = { accessStatus: 'blocked' };
  else if (action === 'unblock') {
    if (snap.data().approvalStatus !== 'active') {
      throw new HttpsError('failed-precondition', 'Алдымен оқушыны қабылдау қажет.');
    }
    patch = { accessStatus: 'allowed' };
  } else throw new HttpsError('invalid-argument', 'Белгісіз әрекет.');

  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: request.auth.uid });
  return { ok: true };
});

exports.teacherRenameStudent = onCall({ region: REGION }, async (request) => {
  await requireTeacher(request);
  const studentId = String(request.data?.studentId || '');
  const name = String(request.data?.name || '').trim();
  if (!/^\d{1,20}$/.test(studentId) || !name || name.length > 120) {
    throw new HttpsError('invalid-argument', 'Оқушы ID-і немесе аты жарамсыз.');
  }
  const ref = db.collection('students').doc(studentId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Оқушы табылмады.');
  await ref.update({ name, updatedAt: FieldValue.serverTimestamp(), updatedBy: request.auth.uid });
  return { ok: true };
});
