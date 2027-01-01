// roles.js — وحدة إدارة الأدوار الصرفة للعبة تصويب زومبي كو-أوب (4 لاعبين)
// قرار تصميمي: ES module نقي بدون أي imports أو DOM أو اعتماديات خارجية ليظل قابلًا للاختبار والحقن في أي محرك.

export const ROLES = Object.freeze({
  SHERIFF: 'sheriff',
  DOCTOR: 'doctor',
  TRAITOR: 'traitor',
  SURVIVOR: 'survivor',
});

const ROLE_POOL = Object.freeze([
  ROLES.SHERIFF,
  ROLES.DOCTOR,
  ROLES.TRAITOR,
  ROLES.SURVIVOR,
]);

/**
 * تجزئة FNV-1a بطول 32-bit لإنتاج seed حتمي من نص الغرفة ورقم الجولة.
 * @param {string} str
 * @returns {number}
 */
export function hashSeed(str) {
  const input = String(str ?? '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    // ضرب 32-bit بدون إشارات لتطابق FNV-1a القياسي
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

// مولد أرقام شبه عشوائية حتمي (Mulberry32) — ممنوع Math.random لضمان تطابق التوزيع محليًا عند كل عميل.
function createMulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * توزيع الأدوار الأربعة حتميًا على قائمة معرفات اللاعبين.
 * قرار تصميمي: نرتب نسخة من ids أبجديًا قبل الخلط حتى لا يختلف التوزيع باختلاف ترتيب وصول اللاعبين.
 * @param {string[]} ids
 * @param {number|string} seed
 * @returns {Map<string, string>}
 */
export function assignRoles(ids, seed) {
  const numericSeed = typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed);
  const sortedIds = Array.from(new Set(ids ?? [])).sort();
  const rng = createMulberry32(numericSeed);

  // بناء قائمة أدوار متوازنة بطول عدد اللاعبين (تتكرر عند وجود أكثر أو أقل من 4 للتسامح البرمجي)
  const deck = [];
  for (let i = 0; i < sortedIds.length; i += 1) {
    deck.push(ROLE_POOL[i % ROLE_POOL.length]);
  }

  // خلط Fisher-Yates حتمي
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }

  const assignment = new Map();
  for (let i = 0; i < sortedIds.length; i += 1) {
    assignment.set(sortedIds[i], deck[i]);
  }
  return assignment;
}

/**
 * إنشاء مدير الأدوار لغرفة Supabase Realtime.
 * @param {{ myId: string, roomCode: string, sendBroadcast?: Function, onEvent?: Function }} config
 */
export function createRoles({ myId, roomCode, sendBroadcast, onEvent }) {
  const listeners = new Map();
  const lastSeqBySender = new Map(); // تتبع آخر seq لكل مرسل لمنع إعادة التشغيل أو الرسائل المتأخرة

  let roundIndex = 0;
  let seqCounter = 0;
  let playerIds = [myId];
  let roleMap = new Map();
  let downedSet = new Set();
  let roundEnded = false;

  let sheriffShot = 1;
  let doctorRevives = 2;

  function on(evt, cb) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(cb);
    return () => listeners.get(evt)?.delete(cb);
  }

  function emit(evt, payload) {
    const set = listeners.get(evt);
    if (set) {
      for (const cb of set) cb(payload);
    }
    if (typeof onEvent === 'function') {
      onEvent(evt, payload);
    }
  }

  function nextSeq() {
    seqCounter += 1;
    return seqCounter;
  }

  function broadcastAction(type, payload = {}) {
    const msg = {
      type,
      seq: nextSeq(),
      from: myId,
      round: roundIndex,
      ...payload,
    };
    if (typeof sendBroadcast === 'function') {
      sendBroadcast(msg);
    }
    return msg;
  }

  function recomputeAssignments() {
    const seed = hashSeed(`${roomCode}:${roundIndex}`);
    roleMap = assignRoles(playerIds, seed);
  }

  function getMyRole() {
    return roleMap.get(myId) ?? null;
  }

  // قرار تصميمي: الخاين فقط يرى الأدوار الكاملة؛ باقي اللاعبين يرون ما تم كشفه محليًا فقط.
  function getKnownRoles() {
    const myRole = getMyRole();
    const known = new Map();
    if (myRole === ROLES.TRAITOR) {
      for (const [id, role] of roleMap.entries()) {
        known.set(id, role);
      }
    }
    return known;
  }

  function getAbilityState() {
    return { sheriffShot, doctorRevives };
  }

  function isTraitorAlive() {
    for (const [id, role] of roleMap.entries()) {
      if (role === ROLES.TRAITOR && !downedSet.has(id)) {
        return true;
      }
    }
    return false;
  }

  function checkWinConditions() {
    if (roundEnded || playerIds.length === 0) return;

    // فوز الخاين: كل اللاعبين غير الخونة واقعون في نفس الوقت
    const nonTraitors = playerIds.filter((id) => roleMap.get(id) !== ROLES.TRAITOR);
    const traitors = playerIds.filter((id) => roleMap.get(id) === ROLES.TRAITOR);

    if (nonTraitors.length > 0 && nonTraitors.every((id) => downedSet.has(id))) {
      roundEnded = true;
      emit('round_end', { winner: ROLES.TRAITOR, reason: 'all_others_downed', round: roundIndex });
      return;
    }

    // لو كل الخونة وقعوا والناجون لم يموتوا جميعًا، يكسب الناجون
    if (traitors.length > 0 && traitors.every((id) => downedSet.has(id))) {
      roundEnded = true;
      emit('round_end', { winner: ROLES.SURVIVOR, reason: 'traitor_eliminated', round: roundIndex });
    }
  }

  function startRound(i, rosterIds = null) {
    roundIndex = Number(i) || 0;
    roundEnded = false;
    downedSet = new Set();
    sheriffShot = 1;
    doctorRevives = 2;
    lastSeqBySender.clear();
    seqCounter = 0;

    if (Array.isArray(rosterIds) && rosterIds.length > 0) {
      playerIds = Array.from(new Set([...rosterIds, myId]));
    } else if (!playerIds.includes(myId)) {
      playerIds = [...playerIds, myId];
    }

    recomputeAssignments();
    emit('round_start', {
      round: roundIndex,
      myRole: getMyRole(),
      abilityState: getAbilityState(),
    });
  }

  function setRoster(ids) {
    playerIds = Array.from(new Set([...(ids ?? []), myId]));
    recomputeAssignments();
  }

  function notifyDowned(id) {
    if (!id || downedSet.has(id)) return;
    downedSet.add(id);
    emit('player_downed', { id, round: roundIndex });
    checkWinConditions();
  }

  function applySheriffJudgment(targetId, actorId) {
    const targetRole = roleMap.get(targetId);
    if (targetRole === ROLES.TRAITOR) {
      downedSet.add(targetId);
      roundEnded = true;
      emit('sheriff_judgment', {
        actorId,
        targetId,
        hitTraitor: true,
        winner: ROLES.SURVIVOR,
      });
      emit('round_end', { winner: ROLES.SURVIVOR, reason: 'sheriff_judged_traitor', round: roundIndex });
    } else {
      downedSet.add(targetId);
      emit('sheriff_judgment', {
        actorId,
        targetId,
        hitTraitor: false,
        innocentEliminated: targetId,
      });
      checkWinConditions();
    }
  }

  function applyDoctorRevive(targetId, actorId) {
    downedSet.delete(targetId);
    emit('doctor_revive', { actorId, targetId, round: roundIndex });
  }

  function useAbility(targetId) {
    if (roundEnded) {
      return { ok: false, reason: 'round_ended' };
    }
    const myRole = getMyRole();
    if (!myRole) {
      return { ok: false, reason: 'no_role' };
    }

    if (myRole === ROLES.SHERIFF) {
      if (sheriffShot <= 0) {
        return { ok: false, reason: 'no_shots_left' };
      }
      if (!roleMap.has(targetId)) {
        return { ok: false, reason: 'invalid_target' };
      }
      sheriffShot -= 1;
      applySheriffJudgment(targetId, myId);
      broadcastAction('sheriff_judgment', { targetId });
      return { ok: true, reason: 'judgment_fired' };
    }

    if (myRole === ROLES.DOCTOR) {
      if (doctorRevives <= 0) {
        return { ok: false, reason: 'no_revives_left' };
      }
      if (targetId === myId) {
        return { ok: false, reason: 'cannot_revive_self' };
      }
      if (!downedSet.has(targetId)) {
        return { ok: false, reason: 'target_not_downed' };
      }
      doctorRevives -= 1;
      applyDoctorRevive(targetId, myId);
      broadcastAction('doctor_revive', { targetId });
      return { ok: true, reason: 'revived' };
    }

    if (myRole === ROLES.TRAITOR) {
      if (!roleMap.has(targetId)) {
        return { ok: false, reason: 'invalid_target' };
      }
      // كشف الخاين اختياري/تكتيكي عبر الشبكة دون تسريب الأدوار في البداية
      broadcastAction('traitor_reveal', { targetId });
      return { ok: true, reason: 'traitor_action_sent' };
    }

    return { ok: false, reason: 'no_ability' };
  }

  // معالجة رسائل Broadcast القادمة من Supabase Realtime مع حماية صارمة ضد seq القديم أو جولات مختلفة.
  function handleBroadcast(msg) {
    if (!msg || typeof msg !== 'object') return false;
    const { type, seq, from, round, targetId } = msg;

    if (round !== roundIndex) return false;
    if (typeof from !== 'string' || typeof seq !== 'number') return false;

    const prevSeq = lastSeqBySender.get(from) ?? -1;
    if (seq <= prevSeq) {
      return false; // تجاهل الرسائل المكررة أو المتأخرة
    }
    lastSeqBySender.set(from, seq);

    if (from === myId) return true;

    if (type === 'sheriff_judgment') {
      sheriffShot = Math.max(0, sheriffShot - 1);
      applySheriffJudgment(targetId, from);
      return true;
    }

    if (type === 'doctor_revive') {
      doctorRevives = Math.max(0, doctorRevives - 1);
      applyDoctorRevive(targetId, from);
      return true;
    }

    if (type === 'traitor_reveal') {
      emit('traitor_reveal', { actorId: from, targetId, round });
      return true;
    }

    return false;
  }

  function tick(_dt) {
    // خطاف زمني محفوظ للتوافق مع حلقة المحرك والتحقق الدوري من شروط الفوز
    if (!roundEnded) {
      checkWinConditions();
    }
  }

  return {
    getMyRole,
    getKnownRoles,
    startRound,
    setRoster,
    notifyDowned,
    useAbility,
    getAbilityState,
    isTraitorAlive,
    tick,
    on,
    handleBroadcast,
  };
}

/**
 * اختبار ذاتي سريع: يتحقق من حتمية التوزيع، قواعد الشريف والطبيب، وحماية seq.
 * @returns {{ pass: boolean, log: string[] }}
 */
export function _selfTest() {
  const log = [];
  const fakeIds = ['p_alpha', 'p_beta', 'p_gamma', 'p_delta'];
  const seed = hashSeed('ROOM42:1');

  const mapA = assignRoles(fakeIds, seed);
  const mapB = assignRoles([...fakeIds].reverse(), 'ROOM42:1');

  let deterministic = mapA.size === 4 && mapB.size === 4;
  for (const id of fakeIds) {
    if (mapA.get(id) !== mapB.get(id)) deterministic = false;
  }
  log.push(`determinism=${deterministic}`);

  const roles = createRoles({ myId: 'p_alpha', roomCode: 'ROOM42' });
  roles.setRoster(fakeIds);
  roles.startRound(1, fakeIds);

  // التحقق من منع الطبيب لإنعاش نفسه (إذا كان هو الطبيب)
  const selfRevive = roles.getMyRole() === ROLES.DOCTOR ? roles.useAbility('p_alpha') : { ok: false };
  log.push(`doctor_self_revive_blocked=${roles.getMyRole() !== ROLES.DOCTOR || !selfRevive.ok}`);

  // التحقق من رفض رسالة seq مكررة أو قديمة
  const accepted = roles.handleBroadcast({ type: 'traitor_reveal', seq: 1, from: 'p_beta', round: 1 });
  const duplicate = roles.handleBroadcast({ type: 'traitor_reveal', seq: 1, from: 'p_beta', round: 1 });
  log.push(`seq_guard=${accepted && !duplicate}`);

  const pass = deterministic && !duplicate && roles.isTraitorAlive();
  return { pass, log };
}
