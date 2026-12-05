/* bbsnd.v1 — original ballpark-organ BGM + SFX for 野球脳トレーニング.
   Melody is an original composition (not a 応援歌, chant, or copyrighted tune). */
(function (global) {
  "use strict";
  var KEY = "bbsnd.v1";
  var BPM = 126;
  var BEAT = 60 / BPM;
  var BARS = 8;
  var LOOP = BARS * 4 * BEAT; // 8 bars of 4/4 ≈ 15.24s
  var BGM_VOL = 0.068;
  var SFX_VOL = 0.28;

  function loadPrefs() {
    var d = { v: 1, sfx: true, bgm: true };
    try {
      var v = JSON.parse(localStorage.getItem(KEY));
      if (v && typeof v === "object") {
        if (typeof v.sfx === "boolean") d.sfx = v.sfx;
        if (typeof v.bgm === "boolean") d.bgm = v.bgm;
      }
    } catch (e) {}
    return d;
  }
  function savePrefs() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, sfx: prefs.sfx, bgm: prefs.bgm })); } catch (e) {}
  }

  var prefs = loadPrefs();
  var ctx = null;
  var master = null, bgmGain = null, sfxGain = null;
  var unlocked = false;
  var silenced = false; // non-persistent, for tests/screenshots
  var bgmOn = false;
  var bgmNext = 0;
  var bgmTimer = 0;
  var noiseBuf = null;

  function AC() { return global.AudioContext || global.webkitAudioContext; }

  function ensure(optCtx) {
    if (optCtx) return optCtx;
    if (ctx) return ctx;
    var C = AC();
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);
    bgmGain = ctx.createGain();
    bgmGain.gain.value = 0;
    bgmGain.connect(master);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = SFX_VOL;
    sfxGain.connect(master);
    return ctx;
  }

  function sfxDest(c) {
    if (c && c !== ctx) return c.destination;
    return sfxGain || (ensure(), sfxGain);
  }
  function bgmDest(c) {
    if (c && c !== ctx) {
      var g = c.createGain();
      g.gain.value = BGM_VOL;
      g.connect(c.destination);
      return g;
    }
    return bgmGain || (ensure(), bgmGain);
  }

  function applyGains(c) {
    if (!ctx || (c && c !== ctx)) return;
    var bgmLevel = (!silenced && prefs.bgm && !document.hidden) ? BGM_VOL : 0;
    var sfxLevel = (!silenced && prefs.sfx) ? SFX_VOL : 0;
    if (bgmGain) bgmGain.gain.setTargetAtTime(bgmLevel, ctx.currentTime, 0.03);
    if (sfxGain) sfxGain.gain.setTargetAtTime(sfxLevel, ctx.currentTime, 0.02);
  }

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  function organNote(c, dest, freq, t0, dur, vel) {
    vel = vel == null ? 1 : vel;
    var g = c.createGain();
    g.connect(dest);
    var o1 = c.createOscillator(); o1.type = "square"; o1.frequency.setValueAtTime(freq, t0);
    var g1 = c.createGain(); g1.gain.value = 0.2 * vel;
    o1.connect(g1); g1.connect(g);
    var o2 = c.createOscillator(); o2.type = "square"; o2.frequency.setValueAtTime(freq * 2, t0);
    var g2 = c.createGain(); g2.gain.value = 0.09 * vel;
    o2.connect(g2); g2.connect(g);
    var o3 = c.createOscillator(); o3.type = "sine"; o3.frequency.setValueAtTime(freq * 3, t0);
    var g3 = c.createGain(); g3.gain.value = 0.05 * vel;
    o3.connect(g3); g3.connect(g);
    var perc = c.createOscillator(); perc.type = "sine"; perc.frequency.setValueAtTime(freq * 4, t0);
    var gp = c.createGain();
    gp.gain.setValueAtTime(0.08 * vel, t0);
    gp.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
    perc.connect(gp); gp.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(1, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.58, t0 + 0.07);
    var rel = Math.max(0.08, dur);
    g.gain.setValueAtTime(0.58, t0 + rel - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + rel + 0.03);
    [o1, o2, o3, perc].forEach(function (o) { o.start(t0); o.stop(t0 + rel + 0.05); });
  }

  function bassNote(c, dest, freq, t0, dur, vel) {
    vel = vel == null ? 1 : vel;
    var g = c.createGain();
    g.connect(dest);
    var o = c.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(freq, t0);
    var o2 = c.createOscillator(); o2.type = "sine"; o2.frequency.setValueAtTime(freq * 0.5, t0);
    var g2 = c.createGain(); g2.gain.value = 0.35 * vel;
    o.connect(g); o2.connect(g2); g2.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.95 * vel, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.start(t0); o.stop(t0 + dur + 0.02);
    o2.start(t0); o2.stop(t0 + dur + 0.02);
  }

  function chord(c, dest, notes, t0, dur, vel) {
    notes.forEach(function (n) { organNote(c, dest, midi(n), t0, dur, (vel || 0.45) * 0.55); });
  }

  function makeNoise(c) {
    if (c === ctx && noiseBuf) return noiseBuf;
    var len = Math.floor(c.sampleRate * 0.2);
    var b = c.createBuffer(1, len, c.sampleRate);
    var d = b.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (c === ctx) noiseBuf = b;
    return b;
  }

  function clap(c, dest, t0, vel) {
    var src = c.createBufferSource();
    src.buffer = makeNoise(c);
    var bp = c.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 0.85;
    var hp = c.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = 600;
    var g = c.createGain();
    g.gain.setValueAtTime((vel || 0.22), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
    src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(dest);
    src.start(t0); src.stop(t0 + 0.08);
  }

  /* Original 8-bar organ march in C, 126 BPM. Call-and-response melody over
     I–IV–V motion, written for this app (not a known 応援歌 or ballpark standard). */
  var MELODY = [
    // bar 1  C
    [0, 64, 0.45], [0.5, 67, 0.45], [1, 72, 0.7], [1.75, 67, 0.45], [2, 69, 0.45], [2.5, 72, 0.45], [3, 67, 0.9],
    // bar 2  F
    [4, 69, 0.45], [4.5, 72, 0.45], [5, 74, 0.7], [5.75, 72, 0.45], [6, 70, 0.45], [6.5, 69, 0.45], [7, 67, 0.9],
    // bar 3  C
    [8, 64, 0.45], [8.5, 67, 0.45], [9, 72, 0.45], [9.5, 76, 0.7], [10.5, 74, 0.45], [11, 72, 0.9],
    // bar 4  G
    [12, 71, 0.45], [12.5, 72, 0.45], [13, 74, 0.7], [13.75, 71, 0.45], [14, 67, 0.45], [14.5, 69, 0.45], [15, 67, 0.9],
    // bar 5  C
    [16, 72, 0.45], [16.5, 76, 0.45], [17, 79, 0.7], [17.75, 76, 0.45], [18, 74, 0.45], [18.5, 72, 0.45], [19, 67, 0.9],
    // bar 6  Am
    [20, 69, 0.45], [20.5, 72, 0.45], [21, 76, 0.7], [21.75, 74, 0.45], [22, 72, 0.45], [22.5, 69, 0.45], [23, 67, 0.9],
    // bar 7  F → G
    [24, 69, 0.45], [24.5, 72, 0.45], [25, 74, 0.45], [25.5, 72, 0.45], [26, 71, 0.45], [26.5, 74, 0.45], [27, 76, 0.9],
    // bar 8  C
    [28, 72, 0.45], [28.5, 67, 0.45], [29, 64, 0.45], [29.5, 67, 0.45], [30, 72, 0.9], [31, 72, 0.9]
  ];
  var BASS = [
    [0, 36, 1.9], [2, 31, 1.9],
    [4, 41, 1.9], [6, 36, 1.9],
    [8, 36, 1.9], [10, 40, 1.9],
    [12, 31, 1.9], [14, 43, 1.9],
    [16, 36, 1.9], [18, 31, 1.9],
    [20, 33, 1.9], [22, 40, 1.9],
    [24, 41, 1.9], [26, 43, 1.9],
    [28, 36, 1.4], [29.5, 31, 0.7], [30, 36, 1.9]
  ];
  var CHORDS = [
    [0, [60, 64, 67], 0.35], [2, [60, 64, 67], 0.3],
    [4, [60, 65, 69], 0.35], [6, [60, 65, 69], 0.3],
    [8, [60, 64, 67], 0.35], [10, [60, 64, 67], 0.3],
    [12, [59, 62, 67], 0.35], [14, [59, 62, 67], 0.3],
    [16, [60, 64, 67], 0.35], [18, [60, 64, 67], 0.3],
    [20, [60, 64, 69], 0.35], [22, [60, 64, 69], 0.3],
    [24, [60, 65, 69], 0.35], [26, [59, 62, 67], 0.35],
    [28, [60, 64, 67], 0.45], [30, [60, 64, 67], 0.7]
  ];

  function scheduleLoop(c, dest, t0) {
    MELODY.forEach(function (n) { organNote(c, dest, midi(n[1]), t0 + n[0] * BEAT, n[2] * BEAT, 0.95); });
    BASS.forEach(function (n) { bassNote(c, dest, midi(n[1]), t0 + n[0] * BEAT, n[2] * BEAT, 0.7); });
    CHORDS.forEach(function (n) { chord(c, dest, n[1], t0 + n[0] * BEAT, n[2] * BEAT, 0.42); });
    for (var b = 0; b < BARS * 4; b++) {
      if (b % 2 === 1) clap(c, dest, t0 + b * BEAT, 0.16);
    }
  }

  function tickBgm() {
    if (!ctx || !bgmOn || silenced || !prefs.bgm || document.hidden) return;
    var now = ctx.currentTime;
    while (bgmNext < now + LOOP + 0.2) {
      scheduleLoop(ctx, bgmGain, bgmNext);
      bgmNext += LOOP;
    }
    bgmTimer = setTimeout(tickBgm, 800);
  }

  function startBgm() {
    if (!ensure() || !prefs.bgm || silenced) return;
    if (bgmOn) return;
    bgmOn = true;
    applyGains();
    bgmNext = ctx.currentTime + 0.05;
    tickBgm();
  }
  function stopBgm() {
    bgmOn = false;
    if (bgmTimer) { clearTimeout(bgmTimer); bgmTimer = 0; }
    applyGains();
  }

  function tone(c, dest, type, freq, t0, dur, vol, atk) {
    var o = c.createOscillator(); o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t0);
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + (atk || 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  /* ピンポン: two bright, short dings (high then a fifth below held slightly). */
  function sfxOk(c, dest, t0) {
    tone(c, dest, "triangle", 1318.5, t0, 0.16, 0.32, 0.006);      // E6
    tone(c, dest, "sine", 1318.5, t0, 0.16, 0.12, 0.006);
    tone(c, dest, "triangle", 987.77, t0 + 0.13, 0.28, 0.3, 0.006); // B5
    tone(c, dest, "sine", 1975.5, t0, 0.08, 0.06, 0.004);
  }
  /* Soft ブブー: low, rounded, no buzz. */
  function sfxBad(c, dest, t0) {
    tone(c, dest, "sine", 196.0, t0, 0.22, 0.22, 0.012);
    tone(c, dest, "triangle", 196.0, t0, 0.22, 0.08, 0.012);
    tone(c, dest, "sine", 174.61, t0 + 0.2, 0.32, 0.2, 0.015);
    tone(c, dest, "triangle", 174.61, t0 + 0.2, 0.32, 0.07, 0.015);
  }
  /* Short rising flourish — not the "Charge" cadence. */
  function sfxFanfare(c, dest, t0) {
    var notes = [64, 67, 71, 72, 76, 79, 84];
    notes.forEach(function (n, i) {
      var t = t0 + i * 0.07;
      organNote(c, dest, midi(n), t, i === notes.length - 1 ? 0.45 : 0.16, 0.85);
    });
    tone(c, dest, "triangle", midi(84), t0 + 0.48, 0.5, 0.12, 0.01);
  }
  function sfxStar(c, dest, t0) {
    tone(c, dest, "sine", 1568.0, t0, 0.18, 0.16, 0.004);
    tone(c, dest, "triangle", 2093.0, t0 + 0.06, 0.28, 0.14, 0.004);
    tone(c, dest, "sine", 2637.0, t0 + 0.12, 0.35, 0.1, 0.004);
  }
  function sfxClick(c, dest, t0) {
    tone(c, dest, "square", 1400, t0, 0.02, 0.05, 0.001);
    tone(c, dest, "sine", 2100, t0, 0.018, 0.03, 0.001);
  }
  function sfxHit(c, dest, t0) {
    tone(c, dest, "square", 180, t0, 0.07, 0.1, 0.004);
    tone(c, dest, "triangle", 740, t0 + 0.04, 0.14, 0.12, 0.004);
  }
  function sfxThrow(c, dest, t0) {
    tone(c, dest, "triangle", 392, t0, 0.08, 0.12, 0.006);
    tone(c, dest, "triangle", 784, t0 + 0.08, 0.14, 0.12, 0.006);
  }
  function sfxGrab(c, dest, t0) { tone(c, dest, "sine", 520, t0, 0.05, 0.08, 0.003); }
  function sfxTick(c, dest, t0) { tone(c, dest, "square", 880, t0, 0.05, 0.05, 0.002); }

  var SFX = {
    ok: sfxOk, bad: sfxBad, fanfare: sfxFanfare, star: sfxStar,
    click: sfxClick, hit: sfxHit, throw: sfxThrow, grab: sfxGrab, tick: sfxTick
  };

  function playSfx(name, delay) {
    if (silenced || !prefs.sfx) return;
    var c = ensure();
    if (!c) return;
    var fn = SFX[name];
    if (!fn) return;
    try { fn(c, sfxDest(c), c.currentTime + (delay || 0)); } catch (e) {}
  }

  function celebrate(stars, cleared) {
    if (silenced || !prefs.sfx) return;
    var n = Math.max(0, stars | 0);
    if (cleared) playSfx("fanfare", 0);
    if (n > 0) {
      var base = cleared ? 0.62 : 0;
      for (var i = 0; i < n; i++) playSfx("star", base + i * 0.16);
    }
  }

  function unlock() {
    var c = ensure();
    if (!c) return Promise.resolve();
    var p = c.state === "suspended" ? c.resume() : Promise.resolve();
    return p.then(function () {
      unlocked = true;
      applyGains();
      if (prefs.bgm && !silenced && !document.hidden) startBgm();
      return c;
    }).catch(function () {});
  }

  function setSfx(on) { prefs.sfx = !!on; savePrefs(); applyGains(); refreshUI(); }
  function setBgm(on) {
    prefs.bgm = !!on; savePrefs(); applyGains();
    if (prefs.bgm && unlocked && !silenced && !document.hidden) startBgm();
    else if (!prefs.bgm) stopBgm();
    refreshUI();
  }
  function silence(v) {
    silenced = !!v;
    applyGains();
    if (silenced) stopBgm();
    else if (unlocked && prefs.bgm && !document.hidden) startBgm();
  }

  document.addEventListener("visibilitychange", function () {
    if (!ctx || !unlocked) return;
    if (document.hidden) {
      try { ctx.suspend(); } catch (e) {}
    } else {
      ctx.resume().then(function () {
        applyGains();
        if (prefs.bgm && !silenced) startBgm();
      }).catch(function () {});
    }
  });

  var firstTapBound = false;
  function onFirstGesture(e) {
    unlock();
    if (e && e.target && e.target.closest && e.target.closest("#sndFab, #sndPanel")) return;
    var t = e && e.target && e.target.closest && e.target.closest("button, a, .choice, .lvCard, .sitCard, .posCard, .stCard, .flyCard, .card");
    if (t) playSfx("click");
  }
  function bindGestures() {
    if (firstTapBound) return;
    firstTapBound = true;
    ["pointerdown", "touchstart", "keydown"].forEach(function (ev) {
      document.addEventListener(ev, onFirstGesture, { capture: true, passive: true });
    });
  }

  /* ---------- corner toggle ---------- */
  var fab, panel;
  function icon() {
    if (silenced || (!prefs.sfx && !prefs.bgm)) return "🔇";
    if (prefs.bgm && prefs.sfx) return "🔊";
    if (prefs.sfx) return "🔔";
    return "🎵";
  }
  function refreshUI() {
    if (fab) {
      fab.textContent = icon();
      fab.setAttribute("aria-label", "おとの せってい");
      fab.classList.toggle("off", silenced || (!prefs.sfx && !prefs.bgm));
    }
    if (panel) {
      var bs = panel.querySelector("[data-k=bgm]");
      var ss = panel.querySelector("[data-k=sfx]");
      if (bs) { bs.classList.toggle("on", prefs.bgm); bs.textContent = prefs.bgm ? "BGM オン" : "BGM オフ"; }
      if (ss) { ss.classList.toggle("on", prefs.sfx); ss.textContent = prefs.sfx ? "こうか音 オン" : "こうか音 オフ"; }
    }
  }
  function togglePanel(show) {
    if (!panel) return;
    var on = show == null ? !panel.classList.contains("on") : !!show;
    panel.classList.toggle("on", on);
    if (fab) fab.setAttribute("aria-expanded", on ? "true" : "false");
  }
  function injectUI() {
    if (document.getElementById("sndFab")) return;
    if (!document.getElementById("sndCss")) {
      var st = document.createElement("style");
      st.id = "sndCss";
      st.textContent =
        "#sndFab{position:fixed;top:max(10px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:25;width:48px;height:48px;border:0;border-radius:50%;background:#fff;box-shadow:0 3px 0 #b9c7d4;font-size:22px;line-height:1;cursor:pointer;color:#10243a}" +
        "#sndFab:active{transform:translateY(2px);box-shadow:none}" +
        "#sndFab.off{opacity:.7}" +
        "@media (min-width:521px){#sndFab,#sndPanel{right:calc(50% - 260px + 10px)}}" +
        "#sndPanel{display:none;position:fixed;top:max(64px,calc(env(safe-area-inset-top) + 58px));right:max(10px,env(safe-area-inset-right));z-index:26;width:200px;background:#fff;border-radius:16px;box-shadow:0 6px 24px #0003;padding:10px;text-align:left}" +
        "#sndPanel.on{display:block}" +
        "#sndPanel .ttl{font-weight:800;font-size:13px;color:#3d5167;margin:0 0 8px;text-align:center}" +
        "#sndPanel button{display:block;width:100%;min-height:48px;border:0;border-radius:12px;background:#eef3f7;font:inherit;font-weight:800;font-size:15px;margin:0 0 6px;color:#10243a;cursor:pointer}" +
        "#sndPanel button.on{background:#e6eeff;color:#1d4ed8}" +
        "#sndPanel button:last-child{margin:0}" +
        "#bMute{display:none !important}#bMute2{visibility:hidden !important;pointer-events:none !important}";
      document.head.appendChild(st);
    }
    fab = document.createElement("button");
    fab.id = "sndFab";
    fab.type = "button";
    fab.title = "おと";
    fab.addEventListener("click", function (e) {
      e.stopPropagation();
      unlock();
      togglePanel();
    });
    panel = document.createElement("div");
    panel.id = "sndPanel";
    panel.innerHTML = '<div class="ttl">おとの せってい</div>' +
      '<button type="button" data-k="bgm"></button>' +
      '<button type="button" data-k="sfx"></button>';
    panel.addEventListener("click", function (e) {
      e.stopPropagation();
      var b = e.target.closest("button[data-k]");
      if (!b) return;
      unlock();
      if (b.getAttribute("data-k") === "bgm") setBgm(!prefs.bgm);
      else setSfx(!prefs.sfx);
    });
    document.addEventListener("click", function (e) {
      if (!panel.classList.contains("on")) return;
      if (e.target.closest && (e.target.closest("#sndFab") || e.target.closest("#sndPanel"))) return;
      togglePanel(false);
    });
    var host = document.body;
    host.appendChild(fab);
    host.appendChild(panel);
    refreshUI();
  }

  /* Offline render of BGM + timed SFX (for the demo video). events: [{t, name}] */
  function renderBuffer(duration, events, opts) {
    opts = opts || {};
    var rate = opts.sampleRate || 44100;
    var C = AC();
    if (!global.OfflineAudioContext && !global.webkitOfflineAudioContext) {
      return Promise.reject(new Error("no OfflineAudioContext"));
    }
    var Off = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    var oc = new Off(2, Math.ceil(rate * duration), rate);
    var dest = oc.createGain();
    dest.gain.value = 1;
    dest.connect(oc.destination);
    var bg = oc.createGain(); bg.gain.value = BGM_VOL; bg.connect(dest);
    var sx = oc.createGain(); sx.gain.value = SFX_VOL; sx.connect(dest);
    var t = 0;
    if (opts.bgm !== false) {
      while (t < duration + 0.01) { scheduleLoop(oc, bg, t); t += LOOP; }
    }
    (events || []).forEach(function (ev) {
      var fn = SFX[ev.name];
      if (fn) try { fn(oc, sx, ev.t); } catch (e) {}
    });
    return oc.startRendering();
  }

  function bufferToWav(buf) {
    var nch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length;
    var ab = new ArrayBuffer(44 + n * nch * 2);
    var v = new DataView(ab);
    function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    w(0, "RIFF"); v.setUint32(4, 36 + n * nch * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * nch * 2, true); v.setUint16(32, nch * 2, true);
    v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * nch * 2, true);
    var ch = []; for (var c = 0; c < nch; c++) ch.push(buf.getChannelData(c));
    var o = 44;
    for (var i = 0; i < n; i++) {
      for (var c = 0; c < nch; c++) {
        var s = Math.max(-1, Math.min(1, ch[c][i]));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  var api = {
    KEY: KEY, BPM: BPM, LOOP: LOOP,
    ensure: function () { return ensure(); },
    unlock: unlock,
    sfx: playSfx,
    celebrate: celebrate,
    setSfx: setSfx,
    setBgm: setBgm,
    silence: silence,
    startBgm: function () { unlock().then(function () { if (prefs.bgm) startBgm(); }); },
    stopBgm: stopBgm,
    prefs: function () { return { sfx: prefs.sfx, bgm: prefs.bgm, unlocked: unlocked, silenced: silenced, state: ctx && ctx.state, bgmOn: bgmOn }; },
    sfxOn: function () { return !silenced && prefs.sfx; },
    renderBuffer: renderBuffer,
    bufferToWav: bufferToWav,
    refreshUI: refreshUI
  };
  global.__SND = api;

  function boot() {
    bindGestures();
    injectUI();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
