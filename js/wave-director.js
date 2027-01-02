// wave-director.js — night/wave state machine. No dependencies.
// Design: each "night" (wave) is harder — more zombies, higher alive cap, faster spawn.
// Wave completes when all zombies have spawned AND nothing is alive.
// Safety: if aliveCount hits 0 but spawns remain, force complete after safetyTimeout.

export function createWaveDirector(options = {}) {
  const cfg = Object.assign({
    baseZombies: 4,            // wave 1 zombies = baseZombies + zombiesPerWave * 1
    zombiesPerWave: 4,         // +4 per wave
    baseMaxActive: 3,          // wave 1 cap = baseMaxActive + maxActivePerWave * 1
    maxActivePerWave: 1,       // +1 per wave
    baseSpawnInterval: 2.0,    // seconds between spawns on wave 1
    spawnIntervalDecay: 0.2,   // seconds shaved per wave
    minSpawnInterval: 0.75,    // floor
    safetyTimeout: 15,         // force-complete if no alive but spawns remain
    maxWave: 6
  }, options);

  let state = null;

  function init() {
    state = {
      started: false,
      wave: 1,
      spawnTimer: 0,
      safetyTimer: 0,
      completed: false,
      time: 0
    };
  }
  init();

  function waveStats(wave) {
    const zombies = cfg.baseZombies + cfg.zombiesPerWave * wave;
    const maxActive = cfg.baseMaxActive + cfg.maxActivePerWave * wave;
    const spawnInterval = Math.max(
      cfg.minSpawnInterval,
      cfg.baseSpawnInterval - cfg.spawnIntervalDecay * (wave - 1)
    );
    return { zombies, maxActive, spawnInterval };
  }

  function start() {
    state.started = true;
  }

  function reset() {
    init();
  }

  function update(dt, worldState) {
    if (!state.started) {
      return { shouldSpawn: false, spawnCount: 0, maxActive: 0, waveComplete: false, night: state.wave };
    }

    state.time += dt;
    const ws = worldState || {};
    const alive = typeof ws.aliveCount === 'number' ? ws.aliveCount : 0;
    const spawned = typeof ws.spawnedThisNight === 'number' ? ws.spawnedThisNight : 0;

    const stats = waveStats(state.wave);
    const allSpawned = spawned >= stats.zombies;

    // Wave completes when every zombie has spawned and none are alive
    if (allSpawned && alive === 0) {
      state.completed = true;
    }

    // Safety valve: no zombies alive but spawns remain → timeout
    if (!allSpawned && alive === 0) {
      state.safetyTimer += dt;
      if (state.safetyTimer >= cfg.safetyTimeout) {
        state.completed = true;
      }
    } else {
      state.safetyTimer = 0;
    }

    if (state.completed) {
      return { shouldSpawn: false, spawnCount: 0, maxActive: stats.maxActive, waveComplete: true, night: state.wave };
    }

    // Normal spawning — one per spawn tick, respecting alive cap
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && alive < stats.maxActive && !allSpawned) {
      state.spawnTimer = stats.spawnInterval;
      return { shouldSpawn: true, spawnCount: 1, maxActive: stats.maxActive, waveComplete: false, night: state.wave };
    }

    return { shouldSpawn: false, spawnCount: 0, maxActive: stats.maxActive, waveComplete: false, night: state.wave };
  }

  function getNight() {
    return state.wave;
  }

  function getWaveStats(wave) {
    const n = typeof wave === 'number' ? wave : state.wave;
    const s = waveStats(n);
    // Speed and resistance scale — consumer applies these to spawned zombies
    return {
      zombies: s.zombies,
      maxActive: s.maxActive,
      spawnInterval: s.spawnInterval,
      speedMul: 1 + 0.1 * (n - 1),
      resistanceMul: 1 + 0.2 * (n - 1)
    };
  }

  function nextWave() {
    if (state.wave >= cfg.maxWave) return false;
    state.wave++;
    state.completed = false;
    state.safetyTimer = 0;
    state.spawnTimer = 0;
    return true;
  }

  function setWave(n) {
    const w = Math.max(1, Math.min(cfg.maxWave, n | 0));
    state.wave = w;
    state.completed = false;
    state.safetyTimer = 0;
    state.spawnTimer = 0;
    return w;
  }

  return { start, reset, update, getNight, getWaveStats, nextWave, setWave };
}
