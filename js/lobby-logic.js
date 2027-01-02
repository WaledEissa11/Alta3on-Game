// lobby-logic.js — pure lobby state. Caller relays events over the network.

export function createLobby(options = {}) {
  const cfg = Object.assign({
    maxPlayers: 4,
    minPlayers: 2,
    hostId: null
  }, options);

  let state = null;

  function init() {
    state = {
      players: new Map(),      // id -> { id, name, ready, joinedAt }
      hostId: cfg.hostId,
      phase: 'waiting',        // waiting | starting | playing | ended
      events: [],
      time: 0
    };
  }
  init();

  function join(id, name) {
    if (state.phase !== 'waiting') return { ok: false, reason: 'phase' };
    if (state.players.has(id)) return { ok: false, reason: 'duplicate' };
    if (state.players.size >= cfg.maxPlayers) return { ok: false, reason: 'full' };
    state.players.set(id, {
      id: id,
      name: (typeof name === 'string' && name) ? name : 'لاعب',
      ready: false,
      joinedAt: state.time
    });
    state.events.push({ type: 'player-joined', id, name: state.players.get(id).name });
    if (!state.hostId) {
      state.hostId = id;
      state.events.push({ type: 'host-assigned', id });
    }
    return { ok: true };
  }

  function leave(id) {
    const p = state.players.get(id);
    if (!p) return { ok: false };
    state.players.delete(id);
    state.events.push({ type: 'player-left', id, name: p.name });
    if (state.hostId === id) {
      const next = state.players.keys().next();
      state.hostId = next.done ? null : next.value;
      if (state.hostId) state.events.push({ type: 'host-assigned', id: state.hostId });
      else state.events.push({ type: 'host-none' });
    }
    return { ok: true };
  }

  function setReady(id, ready) {
    const p = state.players.get(id);
    if (!p) return { ok: false };
    const v = !!ready;
    if (p.ready === v) return { ok: true, changed: false };
    p.ready = v;
    state.events.push({ type: 'ready-changed', id, ready: v });
    return { ok: true, changed: true };
  }

  // Host is implicitly ready when they call start(); other players must be explicitly ready.
  function start() {
    if (state.phase !== 'waiting') return { ok: false, reason: 'phase' };
    if (!state.hostId) return { ok: false, reason: 'no-host' };
    if (state.players.size < cfg.minPlayers) return { ok: false, reason: 'not-enough-players' };

    const notReady = [];
    for (const p of state.players.values()) {
      if (p.id !== state.hostId && !p.ready) notReady.push(p.id);
    }
    if (notReady.length > 0) {
      return { ok: false, reason: 'not-ready', notReady };
    }
    state.phase = 'starting';
    state.events.push({ type: 'start' });
    return { ok: true };
  }

  function update(dt) {
    state.time += dt;
    const ev = state.events.slice();
    state.events.length = 0;
    return ev;
  }

  function getState() {
    const players = [];
    for (const p of state.players.values()) players.push(Object.assign({}, p));
    return {
      phase: state.phase,
      hostId: state.hostId,
      players,
      count: state.players.size,
      maxPlayers: cfg.maxPlayers,
      minPlayers: cfg.minPlayers
    };
  }

  function reset() { init(); }

  return { join, leave, setReady, start, update, getState, reset };
}
