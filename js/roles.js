// roles.js — pure role logic. No dependencies. Seedable randomness.
// Private events (investigation result) return via method return value only;
// public events (callout, traitor reveal) are queued for the caller to broadcast.

const SHERIF = 'sherif';
const DOCTOR = 'doctor';
const TRAITOR = 'traitor';
const SURVIVOR = 'survivor';

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

export function createRoles(options = {}) {
  const cfg = Object.assign({
    investigateCharges: 2,
    callOutCharges: 2,
    assassinateCharges: 1,
    blackoutCharges: 2,
    blackoutCooldown: 45,      // seconds between uses (per traitor)
    blackoutDuration: 10,
    blackoutRadius: 20,
    zombieCallCharges: 2,
    zombieCallCooldown: 60,
    zombieCallCount: 2,
    callOutDuration: 30,       // seconds the mark stays visible (public)
    revealDuration: 20,        // seconds traitor stays revealed after assassination
    finalNight: 6,             // completing this night → team wins if traitor alive
    seed: 1
  }, options);

  let rng = makeRng(cfg.seed);
  let state = null;

  function init() {
    state = {
      players: new Map(),       // id -> { id, role, alive }
      charges: new Map(),       // id -> { [ability]: remaining }
      cooldowns: new Map(),     // id -> { blackout: lastUsedAt, zombieCall: lastUsedAt }
      marked: new Map(),        // targetId -> until (seconds, world time)
      revealed: new Map(),      // traitorId -> until
      time: 0,
      nightComplete: 0,
      winner: null,
      events: []
    };
  }
  init();

  function findAliveByRole(role) {
    for (const p of state.players.values()) {
      if (p.role === role && p.alive) return p;
    }
    return null;
  }

  function countAliveNonTraitors() {
    let n = 0;
    for (const p of state.players.values()) {
      if (p.role !== TRAITOR && p.alive) n++;
    }
    return n;
  }

  function defaultCharges(role) {
    if (role === SHERIF) return { investigate: cfg.investigateCharges, callOut: cfg.callOutCharges };
    if (role === TRAITOR) return { assassinate: cfg.assassinateCharges, blackout: cfg.blackoutCharges, zombieCall: cfg.zombieCallCharges };
    return {};
  }

  function assign(playerIds) {
    if (!Array.isArray(playerIds) || playerIds.length < 2) {
      throw new Error('assign requires an array of at least 2 player IDs');
    }
    const seen = new Set();
    for (const id of playerIds) {
      if (seen.has(id)) throw new Error('assign: duplicate player ID: ' + id);
      seen.add(id);
    }
    const n = playerIds.length;
    const roles = [];
    if (n === 2) roles.push(SHERIF, TRAITOR);
    else if (n === 3) roles.push(SHERIF, DOCTOR, TRAITOR);
    else if (n === 4) roles.push(SHERIF, DOCTOR, SURVIVOR, TRAITOR);
    else {
      roles.push(SHERIF, DOCTOR, TRAITOR);
      for (let i = 4; i < n; i++) roles.push(SURVIVOR);
    }
    shuffle(roles, rng);

    state.players.clear();
    state.charges.clear();
    state.cooldowns.clear();
    state.marked.clear();
    state.revealed.clear();

    const result = [];
    for (let i = 0; i < n; i++) {
      const id = playerIds[i];
      const role = roles[i];
      state.players.set(id, { id, role, alive: true });
      state.charges.set(id, defaultCharges(role));
      result.push({ id, role });
    }
    return result;
  }

  function investigate(sherifId, targetId) {if (state.winner) return null;
    const sherif = state.players.get(sherifId);
    if (!sherif  sherif.role !== SHERIF  !sherif.alive) return null;
    const target = state.players.get(targetId);
    if (!target  !target.alive  sherifId === targetId) return null;
    const ch = state.charges.get(sherifId);
    if (!ch || !ch.investigate) return null;
    ch.investigate--;
    // Private result: return only. Event carries no result so caller keeps it secret.
    state.events.push({ type: 'investigated', by: sherifId, target: targetId });
    return target.role === TRAITOR ? 'traitor' : 'innocent';
  }

  // Only the sherif can call out. No callerId param — the sherif is resolved implicitly.
  function callOut(targetId) {
    if (state.winner) return { marked: false, until: 0 };
    const sherif = findAliveByRole(SHERIF);
    if (!sherif) return { marked: false, until: 0 };
    const target = state.players.get(targetId);
    if (!target  !target.alive  targetId === sherif.id) return { marked: false, until: 0 };
    const ch = state.charges.get(sherif.id);
    if (!ch || !ch.callOut) return { marked: false, until: 0 };
    ch.callOut--;
    const until = state.time + cfg.callOutDuration;
    state.marked.set(targetId, until);
    state.events.push({ type: 'callout', by: sherif.id, target: targetId, until });
    return { marked: true, until };
  }

  function assassinate(traitorId, targetId) {
    if (state.winner) return { ok: false, killed: false };
    const traitor = state.players.get(traitorId);
    if (!traitor  traitor.role !== TRAITOR  !traitor.alive) return { ok: false, killed: false };
    const target = state.players.get(targetId);
    if (!target  !target.alive  traitorId === targetId) return { ok: false, killed: false };
    const ch = state.charges.get(traitorId);
    if (!ch || !ch.assassinate) return { ok: false, killed: false };

    ch.assassinate--;
    // Reveal traitor for revealDuration so the kill has a consequence.
    const revealUntil = state.time + cfg.revealDuration;
    state.revealed.set(traitorId, revealUntil);
    state.events.push({ type: 'traitor-revealed', traitorId, until: revealUntil });

    onPlayerDeath(targetId);
    return { ok: true, killed: true };
  }

  function useBlackout(traitorId) {
    if (state.winner) return { ok: false, radius: 0, duration: 0 };
    const traitor = state.players.get(traitorId);
    if (!traitor  traitor.role !== TRAITOR  !traitor.alive) return { ok: false, radius: 0, duration: 0 };
    const ch = state.charges.get(traitorId);
    if (!ch || !ch.blackout) return { ok: false, radius: 0, duration: 0 };
    const cd = state.cooldowns.get(traitorId) || {};
    if (state.time - (cd.blackout !== undefined ? cd.blackout : -1e9) < cfg.blackoutCooldown) {
      return { ok: false, radius: 0, duration: 0 };
    }
    ch.blackout--;
    cd.blackout = state.time;
    state.cooldowns.set(traitorId, cd);
    state.events.push({ type: 'blackout', by: traitorId, radius: cfg.blackoutRadius, duration: cfg.blackoutDuration });
    return { ok: true, radius: cfg.blackoutRadius, duration: cfg.blackoutDuration };
  }

  function callZombies(traitorId) {
    if (state.winner) return { ok: false, count: 0 };
    const traitor = state.players.get(traitorId);
    if (!traitor  traitor.role !== TRAITOR  !traitor.alive) return { ok: false, count: 0 };
    const ch = state.charges.get(traitorId);
    if (!ch || !ch.zombieCall) return { ok: false, count: 0 };
    const cd = state.cooldowns.get(traitorId) || {};
    if (state.time - (cd.zombieCall !== undefined ? cd.zombieCall : -1e9) < cfg.zombieCallCooldown) {
      return { ok: false, count: 0 };
    }
    ch.zombieCall--;
    cd.zombieCall = state.time;
    state.cooldowns.set(traitorId, cd);
    state.events.push({ type: 'zombie-call', by: traitorId, count: cfg.zombieCallCount });
    return { ok: true, count: cfg.zombieCallCount };
  }function onPlayerDeath(id) {
    const p = state.players.get(id);
    if (!p || !p.alive) return { ok: false };
    p.alive = false;
    state.charges.delete(id);
    state.marked.delete(id);
    state.events.push({ type: 'player-died', id, role: p.role });
    checkWin();
    return { ok: true };
  }

  // Traitor wins only if every non-traitor is dead AND traitor is alive.
  // Team wins if traitor dies, OR final night completes with traitor still alive and someone else alive.
  function checkWin() {
    if (state.winner) return state.winner;
    const traitor = findAliveByRole(TRAITOR);
    const nonTraitors = countAliveNonTraitors();
    let winner = null;
    if (!traitor) winner = 'team';
    else if (nonTraitors === 0) winner = 'traitor';
    else if (state.nightComplete >= cfg.finalNight) winner = 'team';
    if (winner) {
      state.winner = winner;
      state.events.push({ type: 'win', winner });
    }
    return winner;
  }

  // Caller signals when a night completes so the night-finalNight win condition can fire.
  function onNightComplete(night) {
    state.nightComplete = Math.max(state.nightComplete, night | 0);
    return checkWin();
  }

  function update(dt) {
    state.time += dt;
    if (state.winner) {
      const ev = state.events.slice();
      state.events.length = 0;
      return ev;
    }
    for (const [targetId, until] of Array.from(state.marked.entries())) {
      if (state.time >= until) {
        state.marked.delete(targetId);
        state.events.push({ type: 'mark-expired', targetId });
      }
    }
    for (const [traitorId, until] of Array.from(state.revealed.entries())) {
      if (state.time >= until) {
        state.revealed.delete(traitorId);
        state.events.push({ type: 'reveal-expired', traitorId });
      }
    }
    const ev = state.events.slice();
    state.events.length = 0;
    return ev;
  }

  function getState() {
    const players = [];
    for (const p of state.players.values()) {
      players.push({
        id: p.id,
        role: p.role,
        alive: p.alive,
        revealedUntil: state.revealed.get(p.id) || 0,
        markedUntil: state.marked.get(p.id) || 0
      });
    }
    return {
      time: state.time,
      players,
      winner: state.winner,
      nightComplete: state.nightComplete
    };
  }

  function getRole(id) {
    const p = state.players.get(id);
    return p ? p.role : null;
  }

  function isAlive(id) {
    const p = state.players.get(id);
    return !!(p && p.alive);
  }

  function reset(opts) {
    init();
    if (opts && opts.seed !== undefined) rng = makeRng(opts.seed);
  }

  return {
    assign, investigate, callOut, assassinate, useBlackout, callZombies,
    onPlayerDeath, checkWin, onNightComplete, update, getState,
    getRole, isAlive, reset
  };
}
