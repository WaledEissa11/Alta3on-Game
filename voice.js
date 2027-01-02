/* ================= الصوت — Voice chat =================
   WebRTC mesh، والإشارات على Supabase Realtime (نفس اللي اللعبة بتستخدمه).
   اللعبة بتنده تلات فنكشنز بس:
     PlagueVoice.attach({ sb, roomId })   لما اللاعب يدخل غرفة
     PlagueVoice.sync(state)              مع كل تحديث حالة (عشان الأسماء والـ id)
     PlagueVoice.detach()                 لما يخرج أو الغرفة تتقفل
   مفيش أي اعتماد على شكل الـ DOM بتاع اللعبة، فإعادة الرسم مش بتأثر عليه.
*/
(function () {
  'use strict';

  var STUN = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];

  var V = {
    sb: null,
    roomId: null,
    prefix: 'plague-voice-',
    meId: null,
    meName: '',
    players: [],
    channel: null,
    joined: false,
    micOn: true,
    speakerOn: true,
    stream: null,
    peers: {},
    iceServers: STUN.slice(),
    relay: 'none',        // none | turn
    audioCtx: null,
    meterTimer: null,
    audioSink: null,
    dock: null,
    ui: {},
    connecting: false,
    phase: null,
    nightBlocked: false,
    nightMute: true
  };

  /* ---------- helpers ---------- */
  try {
    if (localStorage.getItem('pv_night_mute') === '0') V.nightMute = false;
  } catch (e) {}

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function now() { return Date.now(); }
  function log() {
    try { console.log.apply(console, ['[voice]'].concat([].slice.call(arguments))); } catch (e) {}
  }

  /* ---------- ICE servers: بيسأل السيرفر لو فيه TURN، وإلا STUN ---------- */
  /* ---------- ICE: سيرفر التوصيل عبر Cloudflare TURN (منفذ FastRTC المجاني) ----------
     التوكن اللي تحت هو اللي بيخلي التوصيل شغال. من غيره الصوت بيعتمد على STUN بس. */
  var HF_TOKEN = '';
  var HF_ICE_URL = 'https://fastrtc-turn-service.hf.space/credentials?ttl=3600';
  var icePromise = null;
  function loadIce() {
    if (icePromise) return icePromise;
    icePromise = (async function () {
      if (HF_TOKEN) {
        try {
          var r = await fetch(HF_ICE_URL, { headers: { authorization: 'Bearer ' + HF_TOKEN } });
          if (r.ok) {
            var j = await r.json();
            var list = (j && j.iceServers) || (Array.isArray(j) ? j : null);
            if (list && list.length) {
              V.iceServers = list.concat(STUN);
              V.relay = 'turn';
              return V.iceServers;
            }
          }
        } catch (e) {}
      }
      V.iceServers = STUN.slice();
      V.relay = 'none';
      return V.iceServers;
    })();
    return icePromise;
  }

  /* ---------- الـ dock ---------- */
  function buildDock() {
    if (V.dock) return;
    var css = document.createElement('style');
    css.textContent = [
      '#pv-dock{position:fixed;z-index:1200;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));',
      'font-family:system-ui,-apple-system,"Segoe UI",sans-serif;direction:rtl;font-size:12.5px;',
      'color:#e6f0ff;user-select:none;-webkit-user-select:none;max-width:min(78vw,260px)}',
      '#pv-dock *{box-sizing:border-box}',
      '#pv-card{background:rgba(10,17,32,.92);border:1px solid rgba(120,160,220,.35);border-radius:14px;',
      'box-shadow:0 6px 22px rgba(0,0,0,.45);padding:8px;display:flex;flex-direction:column;gap:7px;backdrop-filter:blur(6px)}',
      '#pv-head{display:flex;align-items:center;gap:6px;font-weight:700}',
      '#pv-dot{width:8px;height:8px;border-radius:50%;background:#64748b;flex:0 0 auto}',
      '#pv-dot.on{background:#22c55e;box-shadow:0 0 8px rgba(34,197,94,.8)}',
      '#pv-dot.warn{background:#f59e0b}',
      '#pv-dot.bad{background:#ef4444}',
      '#pv-title{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.pv-btn{appearance:none;border:1px solid rgba(120,160,220,.4);background:rgba(59,130,246,.22);color:#e6f0ff;',
      'border-radius:10px;padding:6px 9px;font:inherit;font-weight:700;cursor:pointer;line-height:1}',
      '.pv-btn:active{transform:scale(.97)}',
      '.pv-btn.off{background:rgba(148,163,184,.14);color:#94a3b8}',
      '.pv-btn.main{background:linear-gradient(180deg,#3b82f6,#2563eb);border-color:#2563eb}',
      '#pv-peers{display:flex;flex-direction:column;gap:4px}',
      '.pv-peer{display:flex;align-items:center;gap:6px;padding:2px 0}',
      '.pv-peer .nm{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.pv-peer .st{font-size:10.5px;color:#94a3b8}',
      '.pv-peer .st.live{color:#22c55e}',
      '.pv-peer .st.bad{color:#ef4444}',
      '.pv-speak{width:6px;height:6px;border-radius:50%;background:#334155;flex:0 0 auto}',
      '.pv-speak.on{background:#22c55e;box-shadow:0 0 7px rgba(34,197,94,.9)}',
      '#pv-row{display:flex;gap:5px;flex-wrap:wrap}',
      '#pv-note{font-size:10.5px;color:#94a3b8;line-height:1.4}',
      '#pv-audio{position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-10px;top:-10px}'
    ].join('');
    document.head.appendChild(css);

    var dock = el('div');
    dock.id = 'pv-dock';
    var card = el('div');
    card.id = 'pv-card';

    var head = el('div');
    head.id = 'pv-head';
    V.ui.dot = el('span'); V.ui.dot.id = 'pv-dot';
    V.ui.title = el('span', null, 'الصوت'); V.ui.title.id = 'pv-title';
    head.appendChild(V.ui.dot); head.appendChild(V.ui.title);

    V.ui.joinBtn = el('button', 'pv-btn main', '🎙 اتكلم');
    V.ui.joinBtn.type = 'button';
    V.ui.joinBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleJoin(); });

    V.ui.peers = el('div'); V.ui.peers.id = 'pv-peers';

    var row = el('div'); row.id = 'pv-row';
    V.ui.micBtn = el('button', 'pv-btn', '🎙 المايك');
    V.ui.spkBtn = el('button', 'pv-btn', '🔊 السماعة');
    V.ui.nightBtn = el('button', 'pv-btn', '🌙 قفل الليل');
    V.ui.nightBtn.type = 'button';
    V.ui.nightBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setNightMute(!V.nightMute); });
    V.ui.leaveBtn = el('button', 'pv-btn off', 'اقفل');
    [V.ui.micBtn, V.ui.spkBtn, V.ui.leaveBtn].forEach(function (b) { b.type = 'button'; });
    V.ui.micBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setMic(!V.micOn); });
    V.ui.spkBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setSpeaker(!V.speakerOn); });
    V.ui.leaveBtn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); leave(); });
    row.appendChild(V.ui.micBtn); row.appendChild(V.ui.spkBtn); row.appendChild(V.ui.nightBtn); row.appendChild(V.ui.leaveBtn);

    V.ui.note = el('div'); V.ui.note.id = 'pv-note';

    card.appendChild(head);
    card.appendChild(V.ui.joinBtn);
    card.appendChild(V.ui.peers);
    card.appendChild(row);
    card.appendChild(V.ui.note);
    dock.appendChild(card);

    var sink = el('div'); sink.id = 'pv-audio';
    V.audioSink = sink;

    document.body.appendChild(sink);
    document.body.appendChild(dock);
    V.dock = dock;
    renderDock();
  }

  function peerStatusText(p) {
    if (p.status === 'connected') return { t: 'واصل', c: 'live' };
    if (p.status === 'failed') return { t: 'مش واصل', c: 'bad' };
    if (p.status === 'connecting' || p.status === 'new') return { t: 'بيربط…', c: '' };
    if (p.status === 'disconnected') return { t: 'اتقطع', c: 'bad' };
    return { t: 'مستني', c: '' };
  }

  function renderDock() {
    if (!V.dock) return;
    var inRoom = !!(V.roomId && V.meId);
    V.dock.style.display = inRoom ? 'block' : 'none';
    if (!inRoom) return;

    var live = 0, bad = 0;
    Object.keys(V.peers).forEach(function (pid) {
      var p = V.peers[pid];
      if (p.status === 'connected') live++;
      else if (p.status === 'failed') bad++;
    });

    V.ui.joinBtn.style.display = V.joined ? 'none' : 'block';
    V.ui.peers.style.display = V.joined ? 'flex' : 'none';
    V.ui.micBtn.style.display = V.joined ? 'block' : 'none';
    V.ui.spkBtn.style.display = V.joined ? 'block' : 'none';
    V.ui.leaveBtn.style.display = V.joined ? 'block' : 'none';
    V.ui.nightBtn.style.display = V.joined ? 'block' : 'none';
    V.ui.nightBtn.className = 'pv-btn' + (V.nightMute ? '' : ' off');
    V.ui.nightBtn.textContent = V.nightMute ? '🌙 قفل الليل' : '🌙 الليل مفتوح';
    V.ui.note.style.display = V.joined ? 'block' : 'none';

    if (!V.joined) {
      V.ui.dot.className = '';
      V.ui.title.textContent = 'الصوت';
      return;
    }
    V.ui.dot.className = live > 0 ? 'on' : (bad > 0 ? 'warn' : '');
    V.ui.title.textContent = live > 0 ? ('الصوت — ' + live + ' واصل') : 'الصوت — لوحدك';

    var liveMic = V.micOn && !V.nightBlocked;
    V.ui.micBtn.className = 'pv-btn' + (liveMic ? '' : ' off');
    V.ui.micBtn.textContent = V.nightBlocked ? '🌙 الليل — مقفول' : (V.micOn ? '🎙 المايك شغال' : '🔇 المايك مقفول');
    V.ui.spkBtn.className = 'pv-btn' + (V.speakerOn ? '' : ' off');
    V.ui.spkBtn.textContent = V.speakerOn ? '🔊 السماعة' : '🔈 مكتوم';

    var n = '';
    var failed = 0;
    Object.keys(V.peers).forEach(function (pid) { if (V.peers[pid].status === 'failed') failed++; });
    if (V.nightBlocked) n = 'الليل: الكلام مقفول للكل لحد الفجر.';
    else if (failed > 0) n = V.relay === 'turn'
      ? 'اللي جنبه «مش واصل» شبكته قافلة الصوت خالص. جرّبوا يقفل ويشغّل من جديد.'
      : 'اللي جنبه «مش واصل» شبكته ورا NAT ومفيش سيرفر توصيل. لو كنتم على نفس الواي فاي هتسمعوا بعض.';
    else n = V.relay === 'turn' ? 'الصوت بيمر عبر سيرفر توصيل.' : 'الاتصال مباشر من غير سيرفر توصيل.';
    V.ui.note.textContent = n;
    renderPeers();
  }

  function renderPeers() {
    if (!V.dock || !V.ui.peers) return;
    var box = V.ui.peers;
    box.innerHTML = '';
    var ids = Object.keys(V.peers);
    if (!ids.length) {
      var w = el('div', 'pv-peer');
      w.appendChild(el('span', 'nm', 'مستني باقي اللاعبين يدخلوا الصوت…'));
      box.appendChild(w);
      return;
    }
    ids.forEach(function (pid) {
      var p = V.peers[pid];
      var row = el('div', 'pv-peer');
      var sp = el('span', 'pv-speak');
      if (V.levels && V.levels[pid]) sp.className = 'pv-speak on';
      row.appendChild(sp);
      row.appendChild(el('span', 'nm', p.name || 'لاعب'));
      var st = peerStatusText(p);
      var s = el('span', 'st' + (st.c ? ' ' + st.c : ''), st.t);
      row.appendChild(s);
      if (p.micOn === false) row.appendChild(el('span', 'st', '🔇'));
      box.appendChild(row);
    });
  }

  /* ---------- meter (مين بيتكلم) ---------- */
  function ensureCtx() {
    if (V.audioCtx) return V.audioCtx;
    try {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      V.audioCtx = new C();
    } catch (e) { return null; }
    return V.audioCtx;
  }
  function meter(stream, key) {
    var ctx = ensureCtx();
    if (!ctx || !stream) return;
    try {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var src = ctx.createMediaStreamSource(stream);
      var an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.6;
      src.connect(an);
      V.meters = V.meters || {};
      V.meters[key] = { an: an, buf: new Uint8Array(an.fftSize) };
    } catch (e) {}
  }
  function startMeter() {
    if (V.meterTimer) return;
    V.meterTimer = setInterval(function () {
      if (!V.joined) return;
      var changed = false;
      V.levels = {};
      Object.keys(V.meters || {}).forEach(function (key) {
        var m = V.meters[key];
        try {
          m.an.getByteTimeDomainData(m.buf);
          var sum = 0;
          for (var i = 0; i < m.buf.length; i++) { var v = (m.buf[i] - 128) / 128; sum += v * v; }
          var rms = Math.sqrt(sum / m.buf.length);
          var on = rms > 0.035;
          V.levels[key] = on;
          if (!!V.lastLevels[key] !== on) changed = true;
        } catch (e) {}
      });
      V.lastLevels = V.levels;
      if (changed) renderPeers();
    }, 140);
  }

  /* ---------- signaling ---------- */
  function send(payload) {
    if (!V.channel) return;
    try {
      V.channel.send({ type: 'broadcast', event: 'sig', payload: payload });
    } catch (e) { log('send failed', e); }
  }

  function onSig(msg) {
    var d = msg && msg.payload;
    if (!d || !d.type) return;
    if (d.from === V.meId) return;
    if (d.to && d.to !== V.meId) return;
    if (!V.joined) return;

    if (d.type === 'offer') {
      var p = ensurePeer(d.from, d.name);
      if (!p) return;
      applyOffer(p, d.sdp);
    } else if (d.type === 'answer') {
      var pa = V.peers[d.from];
      if (pa) applyAnswer(pa, d.sdp);
    } else if (d.type === 'ice') {
      var pi = V.peers[d.from];
      if (pi) addIce(pi, d.c);
    } else if (d.type === 'need-offer') {
      var pn = ensurePeer(d.from, d.name);
      if (pn && pn.initiator) sendOffer(pn);
    } else if (d.type === 'mute') {
      var pm = V.peers[d.from];
      if (pm) { pm.micOn = d.mic !== false; renderPeers(); }
    } else if (d.type === 'bye') {
      dropPeer(d.from);
    }
  }

  function presencePid(m) {
    if (!m) return null;
    if (m.pid) return String(m.pid);
    if (m.player_id) return String(m.player_id);
    return null;
  }

  function onPresence() {
    if (!V.channel) return;
    var st = {};
    try { st = V.channel.presenceState() || {}; } catch (e) { st = {}; }
    var seen = {};
    Object.keys(st).forEach(function (key) {
      var metas = st[key] || [];
      for (var i = 0; i < metas.length; i++) {
        var pid = presencePid(metas[i]);
        if (!pid || pid === V.meId) continue;
        seen[pid] = true;
        ensurePeer(pid, (metas[i] && metas[i].name) || '');
      }
    });
    Object.keys(V.peers).forEach(function (pid) { if (!seen[pid]) dropPeer(pid); });
    renderDock();
  }

  async function openChannel() {
    if (!V.sb || !V.roomId) return;
    closeChannel();
    var name = (V.prefix || 'plague-voice-') + V.roomId;
    var opts = { config: { broadcast: { self: false }, presence: { key: String(V.meId || 'me') } } };
    var ch;
    try { ch = V.sb.channel(name, opts); } catch (e) { ch = V.sb.channel(name); }
    V.channel = ch;
    ch.on('broadcast', { event: 'sig' }, onSig);
    ch.on('presence', { event: 'sync' }, onPresence);
    ch.on('presence', { event: 'join' }, onPresence);
    ch.on('presence', { event: 'leave' }, onPresence);

    await new Promise(function (resolve) {
      var done = false;
      function finish() { if (!done) { done = true; resolve(); } }
      try {
        ch.subscribe(function (status) {
          log('channel', status);
          if (status === 'SUBSCRIBED') {
            try {
              ch.track({ pid: String(V.meId), name: V.meName || 'لاعب' }).then(function () {
                onPresence();
              }).catch(function (e) { log('track failed', e); });
            } catch (e) {}
            finish();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            finish();
            if (V.joined) setTimeout(function () { if (V.joined) openChannel(); }, 2500);
          }
        });
      } catch (e) { finish(); }
      setTimeout(finish, 6000);
    });
  }

  function closeChannel() {
    if (!V.channel) return;
    try { V.channel.untrack && V.channel.untrack(); } catch (e) {}
    try { V.sb.removeChannel(V.channel); } catch (e) {}
    V.channel = null;
  }

  /* ---------- peers ---------- */
  function ensurePeer(pid, name) {
    pid = String(pid);
    if (!pid || pid === V.meId) return null;
    var p = V.peers[pid];
    if (p) { if (name) p.name = name; return p; }
    p = {
      pid: pid,
      name: name || 'لاعب',
      pc: null,
      audio: null,
      pending: [],
      remoteSet: false,
      status: 'new',
      retries: 0,
      micOn: true,
      initiator: String(V.meId) < pid
    };
    V.peers[pid] = p;
    createPc(p);
    if (p.initiator) sendOffer(p);
    return p;
  }

  function createPc(p) {
    if (p.pc) { try { p.pc.close(); } catch (e) {} }
    var pc;
    try {
      pc = new RTCPeerConnection({ iceServers: V.iceServers, iceCandidatePoolSize: 0 });
    } catch (e) { p.status = 'failed'; return; }
    p.pc = pc;
    p.remoteSet = false;
    p.pending = [];
    p.status = 'new';

    if (V.stream) {
      V.stream.getAudioTracks().forEach(function (t) {
        try { pc.addTrack(t, V.stream); } catch (e) {}
      });
    }

    pc.onicecandidate = function (ev) {
      if (!ev.candidate) return;
      var c = ev.candidate;
      send({ type: 'ice', from: V.meId, to: p.pid, c: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment } });
    };
    pc.ontrack = function (ev) {
      var s = (ev.streams && ev.streams[0]) || null;
      if (!s) { try { s = new MediaStream([ev.track]); } catch (e) { return; } }
      attachAudio(p, s);
    };
    pc.onconnectionstatechange = function () {
      p.status = pc.connectionState;
      if (p.status === 'connected') p.retries = 0;
      if (p.status === 'failed') scheduleRetry(p);
      renderDock();
    };
    pc.oniceconnectionstatechange = function () {
      if (pc.iceConnectionState === 'failed') scheduleRetry(p);
    };
  }

  function attachAudio(p, stream) {
    if (!p.audio) {
      p.audio = document.createElement('audio');
      p.audio.autoplay = true;
      p.audio.setAttribute('playsinline', '');
      p.audio.controls = false;
      p.audio.muted = !V.speakerOn;
      V.audioSink.appendChild(p.audio);
    }
    try { p.audio.srcObject = stream; } catch (e) {}
    var pr = p.audio.play();
    if (pr && pr.catch) pr.catch(function () {});
    meter(stream, p.pid);
  }

  async function sendOffer(p) {
    if (!p.pc) createPc(p);
    try {
      var offer = await p.pc.createOffer({ offerToReceiveAudio: true });
      await p.pc.setLocalDescription(offer);
      send({ type: 'offer', from: V.meId, to: p.pid, name: V.meName, sdp: p.pc.localDescription });
      p.status = 'connecting';
      renderDock();
    } catch (e) { scheduleRetry(p); }
  }

  async function applyOffer(p, sdp) {
    try {
      p.initiator = false;
      await p.pc.setRemoteDescription(sdp);
      p.remoteSet = true;
      await flushIce(p);
      var ans = await p.pc.createAnswer();
      await p.pc.setLocalDescription(ans);
      send({ type: 'answer', from: V.meId, to: p.pid, sdp: p.pc.localDescription });
      p.status = 'connecting';
      renderDock();
    } catch (e) { log('offer failed', e); scheduleRetry(p); }
  }

  async function applyAnswer(p, sdp) {
    try {
      if (!p.pc || p.pc.signalingState === 'stable') return;
      await p.pc.setRemoteDescription(sdp);
      p.remoteSet = true;
      await flushIce(p);
    } catch (e) { log('answer failed', e); }
  }

  async function flushIce(p) {
    var q = p.pending || [];
    p.pending = [];
    for (var i = 0; i < q.length; i++) {
      try { await p.pc.addIceCandidate(q[i]); } catch (e) {}
    }
  }

  function addIce(p, c) {
    if (!c) return;
    if (!p.pc || !p.remoteSet) { (p.pending = p.pending || []).push(c); return; }
    try { p.pc.addIceCandidate(c).catch(function () {}); } catch (e) {}
  }

  function scheduleRetry(p) {
    if (!V.joined) return;
    if (p.retries >= 3) { p.status = 'failed'; renderDock(); return; }
    p.retries++;
    p.status = 'connecting';
    renderDock();
    setTimeout(function () {
      if (!V.joined || !V.peers[p.pid]) return;
      createPc(p);
      if (p.initiator) sendOffer(p);
      else send({ type: 'need-offer', from: V.meId, to: p.pid, name: V.meName });
    }, 900 * p.retries);
  }

  function dropPeer(pid) {
    var p = V.peers[pid];
    if (!p) return;
    if (p.pc) { try { p.pc.close(); } catch (e) {} }
    if (p.audio) {
      try { p.audio.srcObject = null; } catch (e) {}
      try { p.audio.remove(); } catch (e) {}
    }
    if (V.meters) delete V.meters[pid];
    delete V.peers[pid];
    renderDock();
  }

  /* ---------- المايك: الليل في الطاعون صامت ---------- */
  function applyMic() {
    var live = V.micOn && !V.nightBlocked;
    if (V.stream) {
      V.stream.getAudioTracks().forEach(function (t) { t.enabled = live; });
    }
    return live;
  }

  /* ---------- join / leave ---------- */
  async function toggleJoin() {
    if (V.joined) { leave(); return; }
    if (V.connecting) return;
    V.connecting = true;
    V.ui.joinBtn.textContent = 'بيفتح المايك…';
    try {
      var s;
      try {
        s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
          video: false
        });
      } catch (e1) {
        V.connecting = false;
        V.ui.joinBtn.textContent = '🎙 اتكلم';
        V.ui.title.textContent = 'المايك مرفوض — افتح الصلاحية من المتصفح';
        V.ui.dot.className = 'bad';
        return;
      }
      V.stream = s;
      V.joined = true;
      V.micOn = true;
      applyMic();
      meter(s, 'me');
      startMeter();
      await loadIce();
      await openChannel();
      Object.keys(V.peers).forEach(function (pid) {
        var p = V.peers[pid];
        if (!p.pc || !p.pc.getSenders().length) { createPc(p); if (p.initiator) sendOffer(p); }
      });
    } finally {
      V.connecting = false;
      V.ui.joinBtn.textContent = '🎙 اتكلم';
      renderDock();
    }
  }

  function leave() {
    V.joined = false;
    send({ type: 'bye', from: V.meId });
    Object.keys(V.peers).forEach(function (pid) { dropPeer(pid); });
    closeChannel();
    if (V.stream) {
      try { V.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      V.stream = null;
    }
    if (V.meterTimer) { clearInterval(V.meterTimer); V.meterTimer = null; }
    V.meters = {};
    V.levels = {};
    renderDock();
  }

  function setMic(on) {
    V.micOn = !!on;
    var live = applyMic();
    send({ type: 'mute', from: V.meId, mic: live });
    renderDock();
  }

  function setNightMute(on) {
    V.nightMute = !!on;
    try { localStorage.setItem('pv_night_mute', V.nightMute ? '1' : '0'); } catch (e) {}
    var blocked = V.nightMute && V.phase === 'night';
    if (blocked !== V.nightBlocked) {
      V.nightBlocked = blocked;
      if (V.joined) send({ type: 'mute', from: V.meId, mic: applyMic() });
    }
    renderDock();
  }

  function setSpeaker(on) {
    V.speakerOn = !!on;
    Object.keys(V.peers).forEach(function (pid) {
      var p = V.peers[pid];
      if (p.audio) p.audio.muted = !V.speakerOn;
    });
    renderDock();
  }

  /* ---------- public ---------- */
  var API = {
    attach: function (opts) {
      opts = opts || {};
      V.sb = opts.sb || V.sb;
      if (opts.prefix) V.prefix = String(opts.prefix);
      var nextRoom = opts.roomId ? String(opts.roomId) : null;
      if (V.roomId && nextRoom !== V.roomId) {
        leave();
        V.peers = {};
      }
      V.roomId = nextRoom;
      buildDock();
      renderDock();
    },
    sync: function (st) {
      if (!st) return;
      var me = st.me || null;
      var newId = me && me.id != null ? String(me.id) : null;
      var newName = me && me.name ? String(me.name) : '';
      var changed = false;
      if (newId && newId !== V.meId) { V.meId = newId; changed = true; }
      if (newName && newName !== V.meName) { V.meName = newName; changed = true; }
      V.players = st.players || [];
      var phase = (st.room && st.room.phase) ? String(st.room.phase) : null;
      var blocked = V.nightMute && phase === 'night';
      if (blocked !== V.nightBlocked) {
        V.nightBlocked = blocked;
        if (V.joined) {
          var live = applyMic();
          send({ type: 'mute', from: V.meId, mic: live });
        }
      }
      V.phase = phase;
      if (changed && V.joined && V.channel) {
        try { V.channel.track({ pid: String(V.meId), name: V.meName || 'لاعب' }); } catch (e) {}
      }
      if (changed) renderDock();
    },
    detach: function () {
      leave();
      V.peers = {};
      V.roomId = null;
      V.meId = null;
      V.meName = '';
      if (V.dock) V.dock.style.display = 'none';
    },
    state: function () {
      return { joined: V.joined, micOn: V.micOn, relay: V.relay, peers: Object.keys(V.peers), meId: V.meId, roomId: V.roomId, nightMute: V.nightMute, nightBlocked: V.nightBlocked, phase: V.phase };
    },
    _test: { send: send, onSig: onSig, ensurePeer: ensurePeer, V: V, ui: V.ui }
  };

  window.PlagueVoice = API;
  window.VoiceChat = API;
})();
