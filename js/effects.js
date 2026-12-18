(function (game) {
  'use strict';
  const sfx = game.sfx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let track = null;

  function stop() {
    if (!track) return;
    const { el, box, frame, done } = track;
    track = null;
    cancelAnimationFrame(frame);
    sfx.cancel();
    if (box) {
      box.classList.remove('rolling');
      box.querySelectorAll('.cube>span').forEach(cube => cube.style.removeProperty('transform'));
      done?.();
      return;
    }
    el.className = 'film';
    el.querySelectorAll('.flip').forEach(card => card.removeAttribute('aria-hidden'));
    done();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  reduced.addEventListener?.('change', () => { if (reduced.matches) stop(); });

  // 这里仅演出房主已发给本人的点数。每次落地同时触发声音，不卡住叫点。
  function shake(box, done) {
    if (reduced.matches || document.hidden) return;
    stop();
    const cubes = [...box.querySelectorAll('.cube>span')];
    const start = performance.now();
    // 每颗骰子弹起的周期不同，末段缩短并停回朝上的点数面。
    const landings = [
      [100, 310, 546, 814, 1058, 1216, 1310],
      [154, 375, 639, 916, 1120, 1244],
      [76, 258, 512, 781, 1006, 1158, 1250],
      [203, 473, 704, 962, 1180, 1345, 1420],
      [124, 342, 579, 873, 1112, 1301],
      [180, 426, 652, 938, 1170, 1330],
      [85, 268, 561, 743, 1022, 1268, 1380],
      [214, 495, 725, 990, 1190, 1360, 1450]
    ];
    box.classList.add('rolling');
    const scene = track = { box, done, frame: 0 };
    const hits = cubes.map(() => 0);
    function frame(now) {
      if (scene !== track) return;
      const ms = now-start;
      if (!box.isConnected || document.hidden || ms >= 1540) return stop();
      cubes.forEach((cube,i) => {
        const times = landings[i], end = times.at(-1);
        let impact;
        while (ms >= times[hits[i]]) impact = times[hits[i]++];
        const left = Math.max(0, 1-ms/end);
        if (impact !== undefined && ms-impact < 80) sfx.clack((.21 + .77*left) * Math.sqrt(4/cubes.length), i % 4);
        const prev = times[hits[i]-1] || 0, next = times[hits[i]];
        const u = next ? (ms-prev)/(next-prev) : 0;
        const lift = 4*u*(1-u)*Math.min(1, left*2.4);
        const sign = i%2 ? 1 : -1;
        const slide = Math.sin(ms*.022 + .48*i)*Math.min(1, left*2.7);
        const angle = left*left;
        cube.style.transform = `translate(${slide*28}%,${sign*lift*13}%) scale(${1-.18*Math.min(1,left*3)+.06*lift}) rotateX(${sign*angle*790}deg) rotateY(${angle*(520+i*133)}deg)`;
      });
      scene.frame = requestAnimationFrame(frame);
    }
    scene.frame = requestAnimationFrame(frame);
  }

  // 翻牌与轮盘是独立的过场。中间等待玩家选择，跳过过场不提交操作。
  function animate(el, result, done, event) {
    stop();
    if (reduced.matches || document.hidden) return done();
    const cards = [...el.querySelectorAll('.flip')];
    const inspect = cards.length ? 220 + (cards.length-1)*500 + 900 + 460 : 1510 + 90 * Math.max(0, (result.shown?.[0]?.values.length ?? 4) - 4);
    const judgment = inspect + 1050;
    const tension = 0, release = 2760;
    const end = event ? release + 1230 : judgment + 1170;
    const ctx = el.querySelector('canvas')?.getContext('2d');
    const particles = Array.from({ length: 52 }, () => ({
      angle: (Math.random()-.5)*2.55, speed: 85+Math.random()*290,
      life: .24+Math.random()*.56, size: .6+Math.random()*1.45
    }));
    const phases = !event ? [
      [inspect, () => el.classList.add('graded')],
      [judgment, () => {
        el.classList.add('judged');
        sfx.verdict(!result.honest);
      }],
    ] : [
      [tension, () => {
        el.classList.add('tension');
        sfx.suspense();
      }],
      [tension+180, sfx.heartbeat],
      [tension+980, sfx.heartbeat],
      [tension+1620, sfx.heartbeat],
      [tension+2030, sfx.tick],
      [release, () => {
        el.classList.add(event.spared ? 'safe' : 'strike');
        sfx.impact(event.spared);
      }]
    ];
    el.classList.add('running');
    cards.forEach(card => card.setAttribute('aria-hidden','true'));
    if (!cards.length && !event) sfx.flip();
    const scene = track = { el, done, frame: 0 };
    const start = performance.now();
    let flipped = 0, step = 0;
    function draw(now) {
      if (track !== scene) return;
      const age = now - start;
      if (age >= end || document.hidden || !el.isConnected) return stop();
      while (flipped < cards.length && age >= 220 + flipped*500) {
        const card = cards[flipped++];
        card.classList.add('turning');
        if (age < inspect) sfx.flip();
      }
      if (age >= inspect && step === 0) cards.forEach(card => card.removeAttribute('aria-hidden'));
      while (step < phases.length && age >= phases[step][0]) {
        const [time, cue] = phases[step++];
        // 卡顿恢复时不补播过时的心跳或金属声。
        if (!event || time === tension || time === release || age-time < 120) cue();
      }
      if (event && ctx && age >= release && !event.spared) flash(ctx, (age-release)/1000, particles);
      scene.frame = requestAnimationFrame(draw);
    }
    scene.frame = requestAnimationFrame(draw);
  }

  // 暖色余光、向上散开的雾和渐灭的火星。空响保持暗场。
  function flash(ctx, t, particles) {
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,440,184);
    const x = 352, y = 45;
    function halo(cx,cy,r,color) {
      const fog = ctx.createRadialGradient(cx,cy,0,cx,cy,r);
      fog.addColorStop(0,color);
      fog.addColorStop(1,'transparent');
      ctx.fillStyle = fog;
      ctx.fillRect(cx-r,cy-r,r*2,r*2);
    }
    ctx.globalCompositeOperation = 'lighter';
    if (t < .29) {
      ctx.globalAlpha = (1-t/.29)**2;
      halo(x+18,y,170,'#ff7b26');
      halo(x+40,y,100,'#ffa453');
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(1.45,.51);
      halo(21,0,72,'#fffce4');
      ctx.restore();
    }
    for (const p of particles) {
      if (t > p.life) continue;
      const vx = Math.cos(p.angle)*p.speed, vy = Math.sin(p.angle)*p.speed;
      ctx.globalAlpha = 1-t/p.life;
      ctx.strokeStyle = p.size>1.5?'#ffa84c':'#fff5b4';
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(x+t*vx,y+t*vy+150*t*t);
      ctx.lineTo(x+(t+.035)*vx,y+(t+.035)*vy+150*t*t);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = .23*Math.max(0,1-t/1.2);
    for (let i=0; i<14; i++) {
      halo(x+t*(31+i*10)+Math.sin(i+t*4)*16, y-t*(25+i*3)+Math.cos(i+t*7)*12, 10+i+43*t, '#ecded4');
    }
    ctx.globalAlpha = 1;
  }

  function theater() {
    const marks = Array.from({length: game.wheelSize}, (_,i) =>
      `<path transform="rotate(${60*i} 220 92)" d="M220 9l4 7-4 7-4-7Z" fill="#856336"/>`).join('');
    return `<div class="shot" aria-hidden="true">
      <svg class="scenery" viewBox="0 0 440 184">
        <g class="dial" fill="none" stroke="#d7ad61" stroke-width="1">
          <circle cx="220" cy="92" r="89" opacity=".5"/>
          <circle cx="220" cy="92" r="85" opacity=".5" stroke-width="5" stroke-dasharray="1 8"/>
          <circle cx="220" cy="92" r="69" opacity=".45"/>
          ${marks}
        </g>
      </svg>
      <img class="prop" src="assets/saloon-prop.png" alt="" draggable="false">
      <canvas width="880" height="368"></canvas>
    </div>`;
  }
  game.effects = { animate, shake, theater, stop, toggle:sfx.toggle, enabled:sfx.enabled, rustle:sfx.rustle, click:sfx.click };
})(globalThis.Midnight);
