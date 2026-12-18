(function (game) {
  'use strict';
  const icon = id => `<svg class="icon ${id}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const portrait = n => `<span class="portrait animal-${n}" aria-hidden="true"></span>`;

  // 同点数统一花色。左上、右下对角重复，人物牌按中线旋转对印。
  const ink = '#191e2d', red = '#bd1929';
  const suits = [
    'M0-11C-3-6-11-3-11 3A6 6 0 0 0-1 7Q-1 10-5 12H5Q1 10 1 7A6 6 0 0 0 11 3C11-3 3-6 0-11Z',
    'M-3-1A6 6 0 1 1 3-1A6 6 0 1 1 1 6Q1 10 5 12H-5Q-1 10-1 6A6 6 0 1 1-3-1Z',
    'M0 11C-2 8-11 2-11-4C-11-11-3-13 0-7C3-13 11-11 11-4C11 2 2 8 0 11Z'
  ];
  const suit = (n,x,y,k) => `<path fill="currentColor" transform="translate(${x} ${y}) scale(${k})" d="${suits[n]}"/>`;
  const ace = `${suit(0,72,104,4.1)}
    <path fill="#f3c770" d="M73 85a17 17 0 1 0 15 24A18 18 0 0 1 73 85m10 5 2.7 7.3L93 100l-7.3 2.7L83 110l-2.7-7.3L73 100l7.3-2.7Z"/>
    <g fill="none" stroke="#b4883d" stroke-width="1.5"><path d="M46 61h17l9-9 9 9h17M46 155h17l9 9 9-9h17"/></g>`;
  const king = `<g stroke="#1b1d29" stroke-width="1.9" stroke-linejoin="round">
    <path fill="#264676" d="M29 108V82L55 66H90L115 81V108Z"/>
    <path fill="#b52a29" d="M101 75 115 82V108H78ZM29 95l17-20 15 7-14 26H29Z"/>
    <path stroke="#efc253" stroke-width="4" d="m31 108 20-28m43 28 19-22"/>
    <path fill="#edbb49" d="m42 45 8 3 1 20-11 16q26 3 26-18h18l16 14 7-5-10-17v-15Z"/>
    <path fill="#ffebcc" d="M55 34h36l-1 21 5 7-7 3-2 14H61L51 58q-11-12 3-10Z"/>
    <path fill="#142138" d="M54 47q5 20 15 18l11-5 11 5-7 3-5-2-7 2 9 4 8-2-3 13-14 14-13-12-8-21Z"/>
    <path fill="none" d="M62 49q6-4 12 1m8-1 7-1M64 54h8m10-1h5m-9-3-1 9h5"/>
    <path stroke="#efbd55" fill="none" d="m58 65 3 14 10 10M65 71l5 9m10-4-4 9"/>
    <path fill="#ecc14f" d="m44 18 15 10 12-13 12 13 16-10-6 25H50Z"/>
    <path fill="#c91e27" d="m65 31 6-10 6 10-6 6Z"/><path d="M50 38h43m-33 0-6-8m30 8 5-8" fill="none"/>
    <path fill="#ffe195" d="m37 108 12-26 21 17 32-24 9 9-30 24Z"/>
    <path stroke="#21365b" stroke-width="3" d="m49 92 19 15m12-9 22-17M48 101l6 5"/>
  </g>`;
  const queen = `<g stroke="#1b2131" stroke-width="1.9" stroke-linejoin="round">
    <path fill="#c02434" d="M29 108V85l30-15h24l32 20v18Z"/>
    <path fill="#ffebca" d="m63 55-4 22 13 16 18-24-10-21Z"/>
    <path fill="#213c68" d="m61 28 30 3 10 26-2 20 14 10-18 9-15-21-2-27Z"/>
    <path stroke="#f6c048" d="M89 47q13 10 6 24l7 18M87 58l3 19 6 11" fill="none"/>
    <path fill="#fff0d9" d="M54 37q0 13-8 20l7 3q0 15 13 10l12-9 7-15-7-13Z"/>
    <path fill="none" d="M55 48q6-5 12 0m-11 2 8 1 3-2m-13 15 8-1"/>
    <path fill="#efbc50" d="M55 35q22 9 23 28L92 44 80 30Z"/>
    <circle fill="#fff8d9" cx="79" cy="58" r="4"/>
    <path fill="#e8ba50" d="m49 21 13 4 6-12 10 11 15-8-5 21-37 4Z"/>
    <path fill="#ba2033" d="m62 30 7-10 7 9-6 6Z"/>
    <path fill="none" d="m52 36 37-4"/>
    <path fill="#1b375d" d="m42 80 30 23 19-25 5 10-12 20H60L34 89Z"/>
    <path stroke="#f8cc61" fill="none" stroke-width="3" d="m42 86 25 20m17-6 9-13"/>
    <path stroke="#356349" fill="none" stroke-width="3" d="m39 80 6 26m-4-14 8-9"/>
    <path fill="#f5bd42" d="M39 67c-5-11-14 0-7 4-10 6 1 14 6 8 5 8 15-1 7-7 7-7-4-12-6-5Z"/>
    <circle cx="38" cy="72" r="4" fill="#b51c27"/>
  </g>`;
  const royal = half => `<g transform="translate(7.2 4.32) scale(.9 .96)"><rect x="29" y="12" width="86" height="192" fill="#fff8e6" stroke="#212737" stroke-width="2"/>
    ${half}<g transform="rotate(180 72 108)">${half}</g></g>`;
  const joker = `<g stroke="#1c2434" stroke-width="2.6" stroke-linejoin="round">
    <path fill="#be2031" d="m71 125 42-9-17 22 1 15-21-9-9 18-14-23-21 5 8-23Z"/>
    <path fill="#153557" d="m39 120 22 26 7-11 23 11 5-20-15 5Z"/>
    <path fill="#ffe7bd" d="M43 84q1 43 29 50 26-5 29-50Z"/>
    <path fill="#132442" d="m49 96 10 3 9-9-3 17-11-1Zm31 1 14-4-10 14-6-2Z"/>
    <path fill="#fff" d="M58 111q12 8 30-3-13 26-30 3Z"/>
    <path fill="#bd2033" d="M42 88q8-52 49-52l-15 33q38-27 37 10L95 92Z"/>
    <path fill="#203454" d="M36 87q-9-40 34-15l16 8 6-17 17 8-12 19-30-4-18-15Z"/>
    <path fill="#f6bd44" d="M42 81q29-10 59 1l-3 10q-23-9-54 0Z"/>
    <circle fill="#eeb23e" cx="34" cy="85" r="5"/><circle fill="#eeb23e" cx="91" cy="37" r="5"/><circle fill="#eeb23e" cx="112" cy="80" r="5"/>
    <circle fill="#be1931" cx="72" cy="106" r="4"/>
  </g>`;
  const devil = `<g stroke="#261927" stroke-width="3" stroke-linejoin="round">
    <path fill="#271924" d="M54 91Q21 81 38 39q4 25 29 29h10q25-4 29-29 17 42-16 52Z"/>
    <path fill="#c32229" d="M43 94 56 73l16-6 16 6 13 21 13-7-10 29-10 3-5 17-17 21-17-21-5-17-10-3-10-29Z"/>
    <path fill="#281720" d="m44 92 23 11 5 12 5-12 23-11-12 22-16 6-16-6Z"/>
    <path stroke="none" fill="#ffdc74" d="m53 101 12 6-4 3Zm38 0-12 6 4 3Z"/>
    <path fill="#fff6dc" d="m55 119 17 7 17-7-9 16-4-6-4 3-4-3-4 6Z"/>
    <path stroke="none" fill="#ffc16a" d="m72 76 4 10-4 9-4-9Z"/>
  </g>`;
  // 六格是公开的游戏记录。外圈保留重转前的叉，金色三角指向下一格。
  function dial(p, last = null, completed = false) {
    const used = game.rules.used(p), next = game.rules.cursor(p);
    const positions = [[60,23],[92,41.5],[92,78.5],[60,97],[28,78.5],[28,41.5]];
    const holes = positions.map(([x,y],i) => {
      const crossed = (i-p.offset+6)%6 < used;
      const tone = (completed || p.out) && i===last ? 'lost' : i===last ? 'recent' : i===next && !p.out ? 'next' : '';
      return `<g transform="translate(${x} ${y})" class="socket ${tone}">
        <circle r="15" class="pit"/><circle r="11" class="well"/>
        ${crossed?'<path class="cross" d="M-6-6 6 6M6-6-6 6"/>':''}
      </g>`;
    }).join('');
    const old = Array.from({length:Math.max(0,(p.resetAt??0)-(p.cycleAt??0))},(_,i)=>
      `<path class="archived" transform="rotate(${60*i} 60 60)" d="m57 1 6 6m0-6-6 6"/>`).join('');
    return `<svg viewBox="-7 -7 134 134" class="wheel" role="img" aria-label="本场已开枪 ${p.shots} 次，${p.out?'已出局':p.resetAt===null?'可重转':'已重转'}">
      <circle class="bezel" cx="60" cy="60" r="59"/>
      <circle fill="url(#pewter)" cx="60" cy="60" r="53"/>
      ${holes}${old}
      <circle cx="60" cy="60" r="16.5" fill="#0c1516" stroke="url(#g)" stroke-width="2"/>
      <path fill="${p.resetAt===null?'#efd18d':'#8b9391'}" d="M61 48a12 12 0 1 0 10 18 12 12 0 0 1-10-18m6 0 2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>
      ${p.out||completed?'':`<path class="pointer" transform="rotate(${60*next} 60 60)" d="M52-5h16l-8 12z"/>`}
    </svg>`;
  }

  const judgment = `<g stroke="#fae1a6" stroke-linejoin="round" fill="none">
    <path d="M72 28 122 99l-50 61-50-61Z" stroke-width="1.3" opacity=".6"/>
    <path stroke-width="1.4" d="M72 43 113 99 72 149 31 99Z"/>
    <path d="M72 56v77M40 77q8-9 32-9t32 9M50 135h44" stroke-width="5"/>
    <path d="m42 74-18 34h36zm60 0-18 34h36Z" stroke-width="2"/>
    <path fill="#dea842" d="M23 107a19 14 0 0 0 38 0ZM83 107a19 14 0 0 0 38 0ZM56 135l16-17 16 17ZM72 42l7 12-7 12-7-12Z"/>
    <circle cx="72" cy="72" r="7" fill="#792a25" stroke-width="3"/>
  </g>`;
  const pictures = [ace, royal(king), royal(queen), joker, devil, judgment];
  function card(n) {
    if (n == null) return `<span class="card reverse" aria-label="暗牌"><span class="filigree"><img alt="" src="assets/mark.svg"></span></span>`;
    const rank = game.symbols[n], special = n > 2;
    const label = ['JOKER','DEVIL','JUDGE'][n-3];
    const corner = special ? [...label].map((c,i)=>`<text x="13" y="${19+15*i}" font-size="16">${c}</text>`).join('') :
      `<text x="15" y="32" font-size="34">${rank}</text>${suit(n,15,48,.88)}`;
    return `<span class="card face rank-${n}" aria-label="${rank}">
      <svg aria-hidden="true" viewBox="0 0 144 216" fill="currentColor" text-anchor="middle" color="${n===5?'#ffde94':n===2||n===4?red:ink}">
        ${corner}<g transform="rotate(180 72 108)">${corner}</g>
        ${pictures[n]}
        ${special?`<text x="72" y="186" font-size="19">${n===3?'万能':rank}</text>`:''}
      </svg></span>`;
  }
  const patterns = [[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
  function die(n) {
    return `<span class="die value-${n}" aria-label="${n} 点">${patterns[n-1].map(i=>
      `<i style="grid-area:${1+Math.floor(i/3)}/${1+i%3}"></i>`).join('')}</span>`;
  }
  function cube(n) {
    const faces = [n, n === 1 || n === 6 ? 2 : 1, [3,4,2,5,3,4][n-1]];
    return `<span class="cube"><span>${faces.concat(faces.map(i=>7-i)).map(die).join('')}</span></span>`;
  }
  function modeArt(mode) {
    return mode === 'cards' ?
      `<span class="sample fan">${card(0)}${card(2)}${card(1)}</span>` :
      `<span class="sample cups"><span class="cup"><img src="assets/mark.svg" alt=""></span>${cube(5)}${cube(3)}</span>`;
  }
  function crest() {
    return `<div class="crest" aria-hidden="true">${icon('wing')}<img alt="" src="assets/mark.svg">${icon('wing')}</div>`;
  }
  game.art = { dial, icon, portrait, card, die, cube, modeArt, crest };
})(globalThis.Midnight);
