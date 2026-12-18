(function (game) {
  'use strict';
  const { icon, card, dial, portrait, die, cube, crest, modeArt } = game.art;
  const { symbols, modes, effects, DEVIL, JUDGE } = game;
  const app = document.querySelector('#app'), dialog = document.querySelector('dialog');
  const back = document.querySelector('#back'), audio = document.querySelector('#audio');
  const base = location.href.split('#')[0];
  const shareable = location.protocol === 'https:' || location.hostname === 'localhost';
  const invite = new URLSearchParams(location.hash.slice(1));
  const esc = x => String(x).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const copyUrl = info => base + '#room=' + info.room + (info.pin ? '&key=' + info.pin : '') +
    (info.index ? '&via=' + info.index : '');
  const action = (key, text, css = 'secondary', disabled = false) =>
    `<button type="button" data-action="${key}" class="${css}" ${disabled ? 'disabled' : ''}>${text}</button>`;
  const primary = (key, text, disabled = false) => action(key, text, 'primary', disabled);
  const rule = text => `<div class="rule"><span>${text}</span></div>`;
  const panel = (text, css = '') => `<section class="panel ${css}">${text}</section>`;
  const player = id => esc(info.view.names[id]);
  const avatar = id => portrait(info.solo ? info.view.portraits[id] : id);
  const opponents = new Set([1]);
  let session, info, screen, mode = 'cards', count = 2, pendingConnect = 0, toastTimer;
  let selected = [], bid, leaving = false, diceCount = 4;
  const lastShake = []; // 同机每个座位单独记录，叫点和换手不重复摇骰。
  function toast(message) {
    const el = document.querySelector('#notice');
    el.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.textContent = ''; }, 3200);
  }
  function display(key, html) {
    effects.stop();
    screen = key;
    document.body.className = key;
    back.hidden = key === 'home';
    back.innerHTML = icon('arrow') + (key === 'play' ? '退出' : key === 'lobby' ? '离开' : '返回');
    app.inert = false;
    app.innerHTML = html;
    window.scrollTo(0, 0);
  }
  function menu() {
    if (location.hash) history.replaceState(null, '', base);
    info = session = null;
    lastShake.length = 0;
    display('home', `<div class="menu">
      <div class="mast">${crest()}<h1>午夜牌局</h1>${rule('MIDNIGHT BLUFF')}</div>
      <div class="modes" role="group" aria-label="选择玩法">
        ${Object.entries(modes).map(([id,label]) => `<button data-mode="${id}" aria-pressed="${id===mode}">
          <span class="tick">${icon('check')}</span>
          ${modeArt(id)}<b>${label}</b><small>${id === 'cards' ? '暗中出牌，识破谎言' : '轮流叫点，开盅验真'}</small>
        </button>`).join('')}
      </div>
      <div class="start">
        <div class="openers">
          ${primary('solo','人机对战')}
          ${primary(shareable ? 'create' : 'local',shareable ? '创建房间' : '同机开局')}
        </div>
        <div class="pair">
          ${shareable ? action('local', icon('group')+'同机对战') : action('create', icon('plus')+'创建房间')}
          ${action('join',icon('door')+'加入房间')}
        </div>
      </div>
      <div class="caption">${icon('star')} 2 – 4 人 ${icon('star')}</div>
    </div>`);
  }
  function syncBot() {
    if (!info?.solo) return;
    const waiting = leaving || document.hidden || dialog.open ||
      app.querySelector('[data-action="skip"], .dice-box.rolling, .pot-cards.dealt');
    if (waiting) session.pause();
    else session.ready();
    const status = app.querySelector('.thinking');
    if (status) status.classList.toggle('active', !waiting);
  }
  document.addEventListener('visibilitychange', syncBot);
  dialog.addEventListener('close', () => {
    if (!dialog.open) dialog.replaceChildren();
    syncBot();
  });
  function popup(title, html) {
    if (info?.solo) session.pause();
    dialog.innerHTML = `${action('close',icon('close') + '<span class="sr">关闭</span>', 'plain close')}
      <h2 id="modal-title">${title}</h2>${html}`;
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function thinking(t) {
    return `<span class="thinking">${player(t.active)} 正在思考<span aria-hidden="true">...</span></span>`;
  }
  function help() {
    const selectedMode = info?.view?.mode || mode;
    const common = `<h3>质疑与轮盘</h3>
      <p>普通牌或骰子，质疑成功由上家开枪，失败由质疑者开枪。空响继续，击中出局，最后一人获胜。</p>
      <p>金色三角指向下一格，叉号记录已走过的位置。每人整场有一次重转机会。选「重转后开枪」会立即从随机新位置重新开始，之前的叉号移到外圈。</p>`;
    const details = {
      cards: `<h3>暗牌局</h3><div class="legend">${symbols.map((n,i)=>`<span>${card(i)}${n}</span>`).join('')}</div>
        <p>基础牌有 A、K、Q 各 6 张，Joker 2 张。</p>
        <p>每人 5 张，选 1–3 张暗扣，声称都是本轮目标。Joker 万能。下家可接着出牌或质疑上家。只要翻出一张假牌就质疑成功。</p>
        <p><b>裁决牌和恶魔牌不会在同一局出现。</b>开局随机选定一种，整局不变。每轮全桌共发 0、1 或 2 张，三种数量的机会相同。特殊牌只能单出，被质疑时才生效。</p>
        <p><b>恶魔牌</b>　除出牌者外，所有在场玩家从质疑者开始依次开枪，包括手牌已出完的人。</p>
        <p><b>裁决牌</b>　出牌者选一名在场玩家，也能选自己。由出牌者使用自己的轮盘并决定是否重转。若命中，只有目标出局。若出牌者仍在场，轮盘开启新周期，已用的重转机会不会恢复。</p>
        <p>手牌出完者本轮跳过出牌。只剩一人有牌时必须质疑。</p>`,
      dice: `<h3>骰盅局</h3><p>开局前可选每人 4–8 枚骰子，只能看自己的。叫「3 个 5」代表你认为全桌至少有 3 枚骰子是 5 点。1 点只算 1 点。</p>
        <p>下家可以增加数量并任选点数，或保持数量并提高点数。比如「3 个 5」之后，可以叫「3 个 6」或「4 个 1」。</p>
        <p>也可以质疑并开盅。全桌符合的骰子数少于叫的数量，算上家说谎。已经叫到最大时只可质疑。</p>`
    };
    popup('游戏规则', `<div class="manual">${details[selectedMode]}${common}${screen==='play'?'':details[selectedMode==='cards'?'dice':'cards']}
      <p class="sub">本轮第一位接受判定的人下轮先手，出局则顺延。联机由房主开始下一轮。</p></div>`);
  }

  function dicePicker(value, editable = true) {
    return `<div class="dice-setting"><span>每人骰子</span>${editable ?
      `<div role="group" aria-label="每人骰子数量">${game.diceCounts.map(n =>
        `<button type="button" data-dice="${n}" aria-label="${n} 枚" aria-pressed="${value === n}">${n}</button>`).join('')}</div>` :
      `<b>${esc(value)} 枚</b>`}</div>`;
  }
  function setupSolo() {
    display('setup', panel(`${crest()}<h2>人机对战</h2>${rule(modes[mode])}
      ${mode === 'dice' ? dicePicker(diceCount) : ''}
      <p class="sub">选 1–3 位对手入座</p>
      <div class="opponents" role="group" aria-label="选择电脑对手">
        ${game.bots.profiles.map((bot,i) => `<button data-bot="${i}" aria-pressed="${opponents.has(i)}">
          ${portrait(i+1)}<span><b>${bot.name}</b><small>${bot.style}</small></span>
          <span class="tick">${icon('check')}</span></button>`).join('')}
      </div>
      <p class="sub">对手只看自己的${mode==='cards'?'手牌':'骰子'}，会适应你的打法。</p>
      ${primary('soloStart','开始游戏',!opponents.size)}`, 'solo-setup'));
  }
  function setupLocal(values = []) {
    display('setup',panel(`${crest()}<h2>同机对战</h2>${rule(modes[mode])}
      <div class="sizes">${[2,3,4].map(n=>`<button data-size="${n}" aria-pressed="${count===n}">${n} 人</button>`).join('')}</div>
      ${mode === 'dice' ? dicePicker(diceCount) : ''}
      <form id="localForm">
        ${Array.from({length:count},(_,i)=>`<label class="nickname">${portrait(i)}
          <input name="nick" maxlength="10" autocomplete="off" placeholder="玩家 ${i+1}" value="${esc(values[i]||'')}" aria-label="玩家 ${i+1} 的昵称"></label>`).join('')}
        <p class="sub">昵称可留空，按列表顺序轮流传递设备。</p>
        <button class="primary">开始游戏</button>
      </form>`));
  }
  function entry(create, room = '', pin = '', error = '') {
    const invited = !!(room && pin);
    const title = create ? '创建房间' : '加入房间';
    display('setup',panel(`${crest()}<h2>${title}</h2>
      ${rule(create ? modes[mode] : invited ? '房间 ' + esc(room) : '好友联机')}
      <form id="onlineForm">
        <label>你的昵称<input name="nick" required maxlength="12" placeholder="输入昵称" autocomplete="nickname"></label>
        ${create || invited ? '' : `<label>房间号<input name="code" required maxlength="10" placeholder="10 位字母或数字" value="${esc(room)}" autocapitalize="characters" autocomplete="off"></label>`}
        <p class="sub">${shareable ? '联机需要网络连接，房主请保持页面打开。' : '本地文件可用房间号联机。发布到 HTTPS 网站后即可扫码加入。'}</p>
        <p class="error" role="alert">${esc(error)}</p>
        <button class="primary">${title}</button>
      </form>`));
    app.querySelector('form').onsubmit = event => {
      event.preventDefault();
      const form = event.target;
      const value = form.elements.code?.value.trim().toUpperCase() ?? room;
      if (!create && !game.online.validCode(value)) {
        form.querySelector('.error').textContent = '请检查房间号。'; return;
      }
      form.querySelector('button').disabled = true;
      connect(value, pin, form.elements.nick.value.trim(), form);
    };
  }
  async function connect(room, pin, name, form) {
    const id = ++pendingConnect;
    try {
      const client = await game.online.open({
        room, pin, name, mode, first: pin ? Number(invite.get('via')) : 0,
        change: data => { if (id === pendingConnect && !leaving) update(data); }
      });
      if (id !== pendingConnect) return client.close();
      session = client;
    } catch (e) {
      if (id !== pendingConnect) return;
      if (!form) return entry(false,room,pin,e.message);
      form.querySelector('.error').textContent = e.message;
      form.querySelector('button').disabled = false;
    }
  }
  function lobby() {
    const { host, room, view, warning } = info;
    let qr = '<p class="sub">请好友在同一版本的游戏中输入上方房间号。</p>';
    if (shareable) {
      const code = qrcode(0, 'M');
      code.addData(copyUrl(info));
      code.make();
      qr = `<div class="invite"><div class="qr" aria-label="扫码加入房间">${code.createSvgTag({cellSize:4,margin:16,scalable:true})}</div>
        <div><p>扫码或打开链接<br>输入昵称加入</p>${action('copy',icon('copy')+'复制邀请链接')}</div></div>`;
    }
    display('lobby',panel(`${rule(modes[view.mode]+' · 房间号')}<h2 class="code">${room}</h2>
      ${qr}${view.mode === 'dice' ? dicePicker(view.diceCount, host) : ''}<h3>入座玩家 <small>${view.names.length} / 4</small></h3>
      <div class="roster">${view.names.map((_,i)=>`<div>${portrait(i)}<b>${player(i)}</b>
        ${i===view.seat?'（你）':''}<span>${i===0?'房主':'已入座'}</span></div>`).join('')}</div>
      <p class="sub">${warning || (host ? '2–4 人即可开局，房主请保持页面打开。' : '等待房主开局…')}</p>
      ${host ? primary('start','开始游戏',view.names.length < 2) : ''}`));
  }
  async function copy() {
    const url = copyUrl(info);
    try {
      await navigator.clipboard.writeText(url);
      toast('邀请链接已复制');
    } catch {
      popup('复制邀请链接','<input readonly aria-label="邀请链接">');
      const field = dialog.querySelector('input');
      field.value = url;
      field.select();
    }
  }
  function update(data) {
    const last = info;
    if (data.reason) {
      ++pendingConnect;
      dialog.close();
      menu();
      if (last?.room && data.reason.includes('昵称')) {
        entry(false, last.room, last.pin || '', data.reason);
        return;
      }
      toast(data.reason);
      return;
    }
    info = data;
    if (!data.local && data.pin && data.view && location.href !== copyUrl(data)) {
      history.replaceState(null,'',copyUrl(data));
    }
    if (data.status) {
      display('connect', panel(`${crest()}<h2>${data.view ? '连接暂停' : '连接酒馆'}</h2>
        <p class="sub">房间 ${data.room} · 线路 ${data.index+1}</p>
        <p class="connecting" role="status">${data.status}</p>${data.view ? '' : action('back','取消连接')}`));
      return;
    }
    if (data.busy && last?.view === data.view) { app.inert = true; return; }
    if (!data.view.table) return lobby();
    if (data.warning && !last?.warning) toast(data.warning);
    const t = info.view.table;
    if (t.mode === 'dice') {
      const c = t.claim;
      bid = c ? { count: c.count + (c.face === 6 ? 1 : 0), face: c.face % 6 + 1 } : { count:1, face:1 };
    }
    selected = [];
    const prev = last?.view?.table;
    let animation = null;
    if (prev && !last.status && prev.round === t.round && t.result) {
      if (t.result.events.length > (prev.result?.events.length || 0)) animation = 'impact';
      else if (prev.phase === 'turn') animation = 'proof';
    }
    render(animation, prev);
  }
  function seats(t) {
    const spots = {2:['south','north'],3:['south','nw','ne'],4:['south','west','north','east']};
    return `<div class="seats">${t.players.map(p => {
      const me = !info.local && !info.solo && info.view.seat === p.id;
      const current = p.id === t.active && !['reveal','gameEnd'].includes(t.phase);
      const last = t.result?.events.find(e=>e.id===p.id && e.cycleAt==null);
      const title = player(p.id) + (me?' · 你':'');
      const showCount = t.mode === 'cards' && !p.out;
      return `<div data-seat="${p.id}" class="seat ${spots[t.players.length][p.id]} ${current?'current':''} ${p.out?'out':''}" title="${title}">
        <div class="cameo">${avatar(p.id)}${dial(p, last?.slot)}</div>
        ${showCount ? `<b class="seat-info"><span class="seat-name">${title}</span>
          <span class="remaining" aria-label="剩余手牌 ${p.count} 张">${p.count} 张</span></b>` : `<b>${title}</b>`}
        ${p.out?'<span class="eliminated">出局</span>':''}
      </div>`;
    }).join('')}</div>`;
  }
  function header(t) {
    return `<div class="round">${modes[t.mode]}<i>◆</i>第 ${t.round} 轮</div>`;
  }
  function table(t, justPlayed) {
    const c=t.claim, cards=t.mode==='cards';
    // 质疑前只根据公开张数绘制牌背。翻牌过场结束后才把公开的牌面放回桌心。
    let center;
    if (!cards) center = c ? die(c.face) : icon('group');
    else if (!c) center = card(t.target);
    else center = t.result ? t.result.shown[0].values.map(card).join('') : card(null).repeat(c.count);
    return `<div class="table-wrap"><section class="round-table" aria-label="圆桌座位">
      <div class="cloth"></div>
      <div class="pot">
        <small>${cards?'本轮目标':'全桌骰子'}</small>
        <b>${cards?symbols[t.target]:(t.result?t.result.shown.length*(t.diceCount ?? 4):t.total)+' 枚'}</b>
        <div class="pot-cards${justPlayed && cards ? ' dealt' : ''}">${center}</div>
        <span>${!c?'等待首次'+(cards?'出牌':'叫点'):claimText(t)}</span>
        ${c?`<small class="speaker">${player(c.by)} 声称</small>`:''}
      </div>${seats(t)}
    </section></div>`;
  }

  function pass(t) {
    return panel(`${portrait(t.active)}<p class="sub">请将设备交给</p><h2>${player(t.active)}</h2>
      <p>其他人请移开视线</p>${primary('uncover',t.mode==='cards'?'查看手牌':'查看骰子')}`, 'pass');
  }
  function claimText(t) {
    return t.mode === 'cards' ? `${t.claim.count} 张 ${symbols[t.target]}` : `${t.claim.count} 个 ${t.claim.face} 点`;
  }
  function controls(t) {
    if (t.forced) {
      return `<p class="hint">${t.mode==='cards'?'其他人已出完手牌':'叫点已达上限'}，只能质疑。</p>${primary('challenge','质疑上家')}`;
    }
    const cards = t.mode === 'cards';
    const hint = cards && t.hand.some(game.rules.single) ? '特殊牌只能单出，点选可看效果。' : '选 1–3 张牌，Joker 万能。';
    return `${cards ? `<p class="hint">${hint}</p>` : bidControls(t)}
      <div class="actions">${t.claim ? action('challenge','质疑上家','challenge') : ''}
      ${primary(cards?'play':'bid', cards ? '请选择手牌' : '叫点', cards)}</div>`;
  }
  function bidControls(t) {
    const min = !t.claim ? 1 : t.claim.count + (t.claim.face===6?1:0);
    return `<div class="bidder">
      <div class="stepper">${action('less','−','step',bid.count<=min)}<b>${bid.count} 个</b>${action('more','+','step',bid.count>=t.total)}</div>
      <div class="faces">${[1,2,3,4,5,6].map(n=>`<button data-face="${n}" aria-pressed="${n===bid.face}" ${t.claim && t.claim.count===bid.count && n<=t.claim.face?'disabled':''}>${die(n)}</button>`).join('')}</div>
      </div><p class="hint">${t.claim ? '增加数量，或保持数量并提高点数。' : '猜全桌至少有几个相同点数，1 点不作万能。'}</p>`;
  }
  function desk(t) {
    const { seat } = info.view;
    const cards = t.mode === 'cards', mine = t.active === seat, alive = !t.players[seat].out;
    const prompt = mine ? '轮到你了' : info.solo ? thinking(t) : '等待 ' + player(t.active) + ' ' + (cards?'出牌':'叫点');
    const notice = !info.solo ? '牌局会自动同步' : !t.claim ? '本轮由对手先手' :
      player(t.claim.by) + (cards ? ' 刚刚声称有 ' : ' 刚刚叫了 ') + claimText(t);
    const own = !alive ? '你已出局，可以继续观战' : !t.hand.length ? '你已出完手牌，等待本轮结束' :
      cards ? '你的手牌' : '你的骰子';
    const hand = cards ? `<div class="hand">${t.hand.map((n,i) =>
      `<button data-card="${i}" aria-pressed="false" ${!mine||t.forced?'disabled':''}>${card(n)}<span class="pick">${icon('check')}</span></button>`).join('')}</div>` :
      alive ? `<div class="hand roll" role="img" aria-label="你的骰子，${t.hand.join(' 点、')} 点">
        <div class="dice-box" data-count="${t.hand.length}" aria-hidden="true">${t.hand.map(cube).join('')}</div>
      </div>` : '';
    return `<div class="personal">
      <h2 role="status">${prompt}</h2>${rule(own)}${hand}
      <div id="controls">${mine ? controls(t) : `<p class="hint">${notice}</p>`}</div>
    </div>`;
  }
  function refreshBid() {
    const t = info.view.table;
    if (t.claim && t.claim.count === bid.count && bid.face <= t.claim.face) bid.face = t.claim.face + 1;
    app.querySelector('#controls').innerHTML = controls(t);
    app.querySelector('[data-action=bid]').textContent = `叫 ${bid.count} 个 ${bid.face} 点`;
  }
  function pick(i) {
    const t = info.view.table;
    if (selected.includes(i)) selected = selected.filter(id=>id!==i);
    else if (game.rules.single(t.hand[i]) || selected.some(j=>game.rules.single(t.hand[j]))) selected=[i];
    else if (selected.length < 3) selected.push(i);
    else return toast('每次最多出 3 张');
    app.querySelectorAll('[data-card]').forEach((btn,index)=>btn.setAttribute('aria-pressed',selected.includes(index)));
    const kind = t.hand[selected[0]];
    app.querySelector('#controls .hint').textContent = kind===DEVIL ? '恶魔单出 · 被质疑时，其他人全部开枪。' :
      kind===JUDGE ? '裁决单出 · 你的轮盘判定，目标承担结果。' :
      '选 1–3 张牌，Joker 万能。';
    const button = app.querySelector('[data-action=play]');
    button.disabled = !selected.length;
    button.textContent = selected.length ? `打出 ${selected.length} 张 ${symbols[t.target]}` : '请选择手牌';
    effects.rustle();
  }
  // 裁决已结束旧周期时，回放仍显示判定那一刻的轮盘，桌面则显示新周期。
  function eventWheel(t, e) {
    const p = t.players[e.id];
    return e.cycleAt == null ? p : {...p, cycleAt:e.cycleAt, offset:e.offset};
  }
  function wheelRecords(t) {
    return `<div class="records">${t.result.events.map(e => {
      const judge = t.result.special === JUDGE, target = e.target ?? e.id;
      const result = judge ? player(target)+(e.spared?' 安全':' 出局') : e.spared?'空响':'出局';
      return `<div class="record ${e.spared?'safe':'lost'} ${judge?'ruling':''}">
        ${dial(eventWheel(t,e),e.slot,e.cycleAt!=null)}
        <div><b>${player(e.id)}${judge?' 的轮盘':''}</b>
        <small>${e.spin?'重转 · ':''}${result}${e.cycleAt!=null?' · 轮盘更新':''}</small></div>
      </div>`;
    }).join('')}</div>`;
  }

  function outcome(t, animation) {
    const r=t.result, final=t.phase==='gameEnd', mine=info.local||t.active===info.view.seat;
    const devil=r.special===DEVIL, judge=r.special===JUDGE;
    const intro=animation==='proof';
    const label=devil?'恶魔牌 · 出牌者以外全员开枪':judge?'裁决牌 · '+player(t.claim.by)+(r.targets.length?' 裁决 '+player(r.targets[0]):' 指定一人'):'';
    const actor=player(t.active);
    const summary=`<p class="truth" role="status"><b class="${r.honest?'invalid':'valid'}">${r.honest?'质疑失败':'质疑成功'}</b>
      ${label || (t.mode==='cards' ? r.honest?'全部符合目标':'有 '+(t.claim.count-r.matches)+' 张假牌' :
        `实际有 ${r.matches} 个 ${t.claim.face} 点`)}</p>`;
    let content, footer;
    if (animation==='impact') {
      const e=r.events.at(-1), p=eventWheel(t,e);
      // 先标出本次位置，揭晓后才出现新叉号和下一格。
      const before={...p,shots:p.shots-1,out:false};
      content=`<div class="interlude">
        ${rule(judge ? player(e.id)+(e.spin?' 重转轮盘':' 的轮盘') : e.spin?'重转轮盘':'命运轮盘')}
        <h2>${judge?'裁决目标 · '+player(e.target ?? e.id):player(e.id)}</h2>
        <div class="spotlight">
          <div class="aim ${e.spin?'respin':''}">${dial(before)}${dial(p,e.slot,e.cycleAt!=null)}</div>
          ${effects.theater()}
        </div>
        <p class="impact" role="status">${e.spared?'空 响':'击 中'}</p>
      </div>`;
    } else if (!intro && t.phase==='choose') {
      content=`<div class="judgment">${rule('裁决牌生效')}${card(JUDGE)}
        <h2>${actor} 指定一人</h2>
        <p class="sub">${mine?'使用裁决者的轮盘，可以指定自己。':info.solo?thinking(t):'等待出牌者选择…'}</p></div>`;
      footer=mine ? `<div class="targets">${t.players.filter(p=>!p.out).map(p=>
        `<button class="secondary" data-target="${p.id}">${avatar(p.id)}<span>${player(p.id)}${p.id===t.active?'（自己）':''}</span></button>`).join('')}</div>` : '';
    } else if (!intro && t.phase==='wheel') {
      const p=t.players[t.active], canSpin=p.resetAt===null;
      const note=judge?'裁决目标 · '+player(r.targets[0]):devil?'恶魔牌 · 依次开枪':r.honest?'质疑失败':'质疑成功';
      content=`<div class="decision">${rule(note)}
        <h2>${actor} 的轮盘</h2>
        ${dial(p)}
        <p class="sub">${judge?'仅目标承担结果，由裁决者决定是否重转。':'金色标记为本次位置，× 为已走过的位置'}</p>
        ${mine?`<p class="spin-note">${canSpin?'整场可重转一次，重转后从新位置开始。':'本场已重转，外圈保留之前的记录。'}</p>`:''}
        ${wheelRecords(t)}</div>`;
      footer=mine ? `<div class="actions wheel-actions">${canSpin?action('respin','重转后开枪'):''}${primary('shoot',canSpin?'直接开枪':'开枪')}</div>` :
        `<p class="sub">${info.solo?thinking(t):'等待 '+actor+' 选择…'}</p>`;
    } else {
      const shown=t.mode==='cards' ?
        `<div class="proof">${r.shown[0].values.map(n=>{
          const match=game.rules.matchesCard(n,t.target,t.claim.count);
          return `<div class="flip ${match?'valid':'invalid'}" role="img" aria-label="${symbols[n]}，${match?'符合':'不符合'}目标">
            ${card(null)}${card(n)}<span class="stamp">${icon(match?'check':'close')}</span></div>`;
        }).join('')}</div>` :
        `<div class="dice-proof" data-count="${t.diceCount ?? 4}">${r.shown.map(({id,values})=>`<div><b>${player(id)}</b>
          ${values.map((n,i)=>`<span style="--i:${i}" class="toss ${n===t.claim.face?'hit':''}">${cube(n)}</span>`).join('')}</div>`).join('')}</div>`;
      content=`<div class="evidence">
        ${rule(t.mode==='cards'?'翻牌时刻':'开盅时刻')}
        <p class="statement">${player(r.challenger)} 质疑 ${player(t.claim.by)} 的「${claimText(t)}」</p>
        ${shown}${summary}
        ${intro?'':`<div class="verdict" role="status">${wheelRecords(t)}
          ${final?`<h3 class="win">${icon('prize')}${player(t.winner)} 获胜</h3>`:
            `<p class="sub">下一轮由 ${actor} 先手</p>`}</div>`}
      </div>`;
      if(!intro) footer=final ? primary('home','返回酒馆') : info.host ? primary('next','开始下一轮') : '<p class="sub">等待房主开始下一轮…</p>';
    }
    return panel(`<div class="film">${content}</div>
      <div class="film-actions">${animation?action('skip',icon('skip')+'跳过动画','plain skip'):footer||''}</div>`,'result');
  }
  function render(animation, previous) {
    const t=info.view.table;
    const shown=animation?previous:t;
    const justPlayed=t.phase==='turn' && t.claim && previous?.round===t.round && previous.turn<t.turn;
    const panelHTML=t.phase!=='turn'?outcome(t,animation):info.covered?pass(t):desk(t);
    display('play',`<div class="game">${header(t)}
      <div class="layout">${table(shown, justPlayed)}<div class="stage">${panelHTML}</div></div></div>`);
    if (animation) {
      const film=app.querySelector('.film');
      const event=animation==='impact'?t.result.events.at(-1):null;
      effects.animate(film,t.result,()=>{
        if (film.isConnected && !leaving && !info?.status && info?.view?.table===t) render(null);
      },event);
    }
    if (app.querySelector('.bidder')) refreshBid();
    const box = app.querySelector('.dice-box'), seat = info.view.seat;
    if (box && lastShake[seat] !== t.round) {
      lastShake[seat] = t.round;
      if (info.local || t.turn === 1) effects.shake(box, () => {
        if (box.isConnected && info?.view?.table === t) syncBot();
      });
    }
    if (!animation && info.solo) {
      const dealt = app.querySelector('.pot-cards.dealt');
      if (dealt) {
        // 等实际落牌动画结束；系统减少动态效果或动画取消时也会继续。
        Promise.allSettled(dealt.getAnimations().map(a => a.finished)).then(() => {
          if (!dealt.isConnected || info?.view?.table !== t) return;
          dealt.classList.remove('dealt');
          syncBot();
        });
      } else syncBot();
    }
  }

  async function home() {
    if (leaving) return;
    leaving = true;
    pendingConnect++;
    dialog.close();
    effects.stop();
    const current = session;
    try { await current?.leave?.(); }
    finally { leaving = false; menu(); }
  }
  function goBack() {
    if (!session || (!info.view && screen === 'connect') || info.view?.table?.phase === 'gameEnd') return home();
    const reason = info.local || info.solo ? '离开后，本场进度会清空。' : info.host ?
      '你是房主，退出将解散整个房间。' : info.view.table ? '你的座位会保留，请使用原浏览器和邀请链接返回。' : '确认离开当前房间？';
    popup('返回酒馆',`<p>${reason}</p><div class="actions">${action('close','留下') + primary('home','退出')}</div>`);
  }
  const actions = {
    back: goBack, home, close: () => dialog.close(), help, copy,
    solo: setupSolo,
    soloStart() {
      session = game.solo([...opponents].sort(), mode, update, diceCount);
      session.show();
    },
    local: () => setupLocal(), create: () => entry(true), join: () => entry(false),
    audio() { soundButton(effects.toggle()); },
    skip: effects.stop,
    more: () => { bid.count++; refreshBid(); },
    less: () => { bid.count--; refreshBid(); },
    play: () => session.dispatch({type:'play',indices:selected.slice()}),
    bid: () => session.dispatch({type:'bid',...bid})
  };
  document.addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (!btn || btn.disabled || (btn.type==='submit' && btn.form) || leaving) return;
    const d = btn.dataset;
    if (event.detail > 1 && (d.target!=null || ['uncover','challenge','next','home','start','shoot','respin'].includes(d.action))) return;
    if (d.action!=='audio' && d.action!=='skip') effects.click();
    if (d.target != null) {
      session.dispatch({type:'choose',target:Number(d.target)});
    } else if (d.mode) {
      mode = d.mode;
      app.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed',b===btn));
    } else if (d.dice) {
      const n = Number(d.dice);
      if (screen === 'lobby') {
        if (info.host && info.view.diceCount !== n) session.dispatch({type:'diceCount',count:n});
      } else {
        diceCount = n;
        app.querySelectorAll('[data-dice]').forEach(b => b.setAttribute('aria-pressed',b===btn));
      }
    } else if (d.bot != null) {
      const id = Number(d.bot);
      if (opponents.has(id)) opponents.delete(id);
      else opponents.add(id);
      btn.setAttribute('aria-pressed', opponents.has(id));
      app.querySelector('[data-action="soloStart"]').disabled = !opponents.size;
    } else if (d.size) {
      count = Number(d.size);
      setupLocal([...app.querySelectorAll('input')].map(i => i.value));
    } else if (d.card != null) pick(+d.card);
    else if (d.face) { bid.face=+d.face; refreshBid(); }
    else if (d.action) {
      try {
        if (actions[d.action]) actions[d.action]();
        else session.dispatch({type:d.action});
      } catch (err) { toast(err.message); }
    }
  });
  document.addEventListener('submit',e=>{
    if (e.target.id!=='localForm') return;
    e.preventDefault();
    const names = [...e.target.querySelectorAll('input')].map((el,i)=>el.value.trim()||'玩家 '+(i+1));
    if (new Set(names).size!==names.length) return toast('请为玩家使用不同昵称');
    session = game.local(names, mode, update, diceCount);
    session.show();
  });
  function soundButton(on) {
    audio.innerHTML = icon(on?'sound':'mute');
    audio.setAttribute('aria-label',on?'关闭音效':'开启音效');
    audio.setAttribute('aria-pressed', String(on));
  }
  soundButton(effects.enabled());
  document.querySelector('.fireflies').innerHTML = Array.from({length:32},(_,i)=>
    `<i style="left:${(i*37)%100}%;top:${(i*47)%100}%;animation-delay:-${i*.87}s;animation-duration:${6+i%7}s"></i>`).join('');
  const room = invite.get('room')?.toUpperCase(), pin = invite.get('key') || '';
  if (!game.online.validCode(room)) menu();
  else if (game.online.saved(room)) connect(room,pin);
  else entry(false,room,pin);
})(globalThis.Midnight);
