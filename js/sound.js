// 在用户第一次操作时建立声音环境。音效完全在本地合成。
(function (game) {
  'use strict';
  const key = 'midnight.sfx';
  let audio, output, noise, enabled = true;
  const voices = new Set();
  try { enabled = localStorage.getItem(key) !== 'off'; } catch {}

  function unlock() {
    if (!enabled) return;
    try {
      if (!audio) {
        audio = new (window.AudioContext || window.webkitAudioContext)();
        const master = audio.createGain();
        master.gain.value = .64;
        output = audio.createDynamicsCompressor();
        output.threshold.value = -13;
        output.ratio.value = 6;
        output.connect(master).connect(audio.destination);
        noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random()*2-1;
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch { enabled = false; }
  }
  document.addEventListener('click', unlock, true);
  document.addEventListener('keydown', unlock, true);

  function cancel() {
    for (const v of voices) { v.stop(); v.disconnect(); }
    voices.clear();
  }
  function toggle() {
    enabled = !enabled;
    if (!enabled) cancel();
    else { unlock(); note(520, .12, .09); }
    try { localStorage.setItem(key, enabled ? 'on' : 'off'); } catch {}
    return enabled;
  }
  function voice(source, signal, t, duration, volume, attack) {
    const envelope = audio.createGain();
    envelope.gain.setValueAtTime(0, t);
    envelope.gain.linearRampToValueAtTime(volume, t + attack);
    envelope.gain.exponentialRampToValueAtTime(.0001, t + duration);
    signal.connect(envelope).connect(output);
    voices.add(source);
    source.onended = () => voices.delete(source);
    source.start(t);
    source.stop(t + duration + .01);
  }
  function note(hz, duration, volume, end = hz, delay = 0, attack = .005) {
    if (!enabled || !output || audio.state !== 'running') return;
    const t = audio.currentTime + delay;
    const v = audio.createOscillator();
    v.frequency.setValueAtTime(hz, t);
    v.frequency.exponentialRampToValueAtTime(end, t + duration);
    voice(v, v, t, duration, volume, attack);
  }
  function air(hz, duration, volume, delay = 0, attack = .003, width = .7) {
    if (!enabled || !output || audio.state !== 'running') return;
    const t = audio.currentTime + delay;
    const v = audio.createBufferSource(), filter = audio.createBiquadFilter();
    v.buffer = noise;
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = width;
    v.connect(filter);
    voice(v, filter, t, duration, volume, attack);
  }
  function flip() {
    air(1800, .36, .21, .06, .12);
    air(3800, .22, .14, .26, .025);
    note(172, .21, .12, 78, .58);
    air(590, .12, .24, .58);
  }
  // 短促的高频碰撞声叠加木盒低音，后几次落地逐渐减弱。
  function clack(strength, index) {
    const pitch = [1030, 1310, 945, 1160][index];
    air(pitch*3.2, .049, .29*strength, 0, .001, 1.3);
    note(pitch, .063, .085*strength, pitch*.77, 0, .001);
    note(328, .103, .13*strength, 140, .002, .002);
    air(1550, .075, .11*strength, .012, .001);
  }
  function verdict(success) {
    // 质疑成功是上行的清亮和弦，失败是下行的小调。
    const melody = success ? [523,659,784] : [330,247,165];
    melody.forEach((hz,i) => {
      note(hz, .69, .17, hz*.999, .113*i);
      note(hz*2.01, .38, .05, hz*2, .113*i);
    });
    note(success ? 262 : 82, .85, .19);
  }
  function heartbeat() {
    note(106, .24, .29, 49, 0, .018);
    note(156, .14, .075, 82);
    note(93, .23, .20, 45, .156, .023);
  }
  function tick() {
    air(3200, .07, .24);
    note(1270, .095, .072, 840);
    note(2720, .12, .035, 2240);
  }
  function suspense() {
    note(54, 2.05, .14, 93, 0, .55);
    note(110, 2, .045, 151, 0, .48);
    air(240, 1.9, .14, 0, .72);
    for (const delay of [0,.064,.143,.24,.36,.51,.70,.93,1.21]) {
      air(1900, .083, .15, delay);
      note(850, .10, .076, 515, delay);
    }
  }
  function impact(spared) {
    if (spared) {
      tick();
      air(900, .12, .33, .035);
      note(525, .23, .12, 340, .035);
      air(1900, .33, .033, .18);
    } else {
      // 短瞬态、低频尾音和两道更轻的房间反射。
      air(3900,.125,.56);
      air(860,.47,.67);
      air(230,1.07,.59,.015,.024);
      note(184,.44,.39,32);
      note(82,.83,.23,38,.04);
      air(1260,.55,.19,.094);
      air(560,.82,.15,.203);
    }
  }
  game.sfx = {
    enabled: () => enabled, toggle, cancel, flip, clack, verdict, suspense, heartbeat, tick, impact,
    click: () => note(485,.075,.05,330), rustle: () => air(2600,.14,.115)
  };
})(globalThis.Midnight);
