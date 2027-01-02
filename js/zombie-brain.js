// zombie-brain.js — FSM for zombie perception. No dependencies.
// Rule: once a player is seen, the zombie commits to lastKnownPos for lockDuration
// even if sight is lost — prevents jitter when player briefly leaves view.

export function createZombieBrain(options = {}) {
  const cfg = Object.assign({
    lockDuration: 3,           // seconds committed to last-known after sight is lost
    huntSpeed: 2,              // speed multiplier when player is known
    searchSpeed: 1,            // speed multiplier when searching last-known
    attackRange: 1.5,          // distance (world units) at which attack state triggers
    attackCooldown: 1,         // seconds between attack triggers
    searchDuration: 15,        // seconds to search a last-known before going idle
    initialHealth: 2
  }, options);

  let state = null;
function init() {
    state = {
      phase: 'idle',           // idle | search | hunt | attack | dying
      time: 0,
      lockedUntil: 0,
      lastKnownPos: null,      // {x, z} or {x, y} — copied from perception, opaque to us
      searchStartTime: 0,
      attackCooldown: 0,
      health: cfg.initialHealth
    };
  }
  init();

  function update(dt, perception) {
    state.time += dt;
    state.attackCooldown = Math.max(0, state.attackCooldown - dt);

    // Dying is terminal
    if (state.phase === 'dying') {
      return { state: 'dying', moveTarget: null, speed: 0, attackReady: false };
    }

    // Health can arrive via perception (game may compute it) or via onDamage
    if (perception.health !== undefined && perception.health < state.health) {
      state.health = perception.health;
    }
    if (state.health <= 0) {
      state.phase = 'dying';
      return { state: 'dying', moveTarget: null, speed: 0, attackReady: false };
    }

    const seesPlayer = !!perception.seesPlayer;
    const distance = typeof perception.distance === 'number' ? perception.distance : Infinity;

    // On sight: refresh lock and last-known
    if (seesPlayer && perception.lastKnownPos) {
      state.lockedUntil = state.time + cfg.lockDuration;
      state.lastKnownPos = Object.assign({}, perception.lastKnownPos);
    }

    const locked = state.time < state.lockedUntil;

    // Transitions
    if (seesPlayer) {
      if (distance <= cfg.attackRange) {
        if (state.phase !== 'attack') state.phase = 'attack';
      } else if (state.phase !== 'attack') {
        state.phase = 'hunt';
      }
    } else if (locked && state.lastKnownPos) {
      if (state.phase !== 'hunt' && state.phase !== 'attack') {
        state.phase = 'hunt';
      }
    } else if (state.phase === 'hunt' || state.phase === 'attack') {
      state.phase = 'search';
      state.searchStartTime = state.time;
    }

    // Behavior
    let moveTarget = null;
    let speed = 0;
    let attackReady = false;

    switch (state.phase) {
      case 'idle':
        speed = 0;
        break;

      case 'hunt':
        moveTarget = state.lastKnownPos;
        speed = cfg.huntSpeed;
        if (seesPlayer && distance <= cfg.attackRange) {
          state.phase = 'attack';
        }
        break;

      case 'attack':
        moveTarget = state.lastKnownPos;
        speed = 0;
        if (seesPlayer && distance <= cfg.attackRange) {
          if (state.attackCooldown <= 0) {
            attackReady = true;
            state.attackCooldown = cfg.attackCooldown;
          }
        } else if (seesPlayer && distance > cfg.attackRange * 1.5) {
          state.phase = 'hunt';
        } else if (!seesPlayer) {
          state.phase = 'hunt';
        }
        break;

      case 'search':
        moveTarget = state.lastKnownPos;
        speed = cfg.searchSpeed;
        if (state.time - state.searchStartTime >= cfg.searchDuration) {
          state.phase = 'idle';
          state.lastKnownPos = null;
          speed = 0;
          moveTarget = null;
        }
        break;

      case 'dying':
        speed = 0;
        break;
    }

    return {
      state: state.phase,
      moveTarget: moveTarget,
      speed: speed,
      attackReady: attackReady
    };
  }

  function onDamage(amount) {
    state.health -= amount;
    if (state.health <= 0 && state.phase !== 'dying') {
      state.phase = 'dying';
    }
    return state.phase === 'dying';
  }

  function getState() {
    return {
      phase: state.phase,
      health: state.health,
      locked: state.time < state.lockedUntil,
      lastKnownPos: state.lastKnownPos ? Object.assign({}, state.lastKnownPos) : null,
      attackCooldown: state.attackCooldown
    };
  }

  function reset() { init(); }

  return { update, onDamage, getState, reset };
}
