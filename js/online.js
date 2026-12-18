(function (court) {
  'use strict';

  const { identity, code, validCode, channel, nonce } = court.privacy;
  const storageKey = room => 'midnight.v3.' + room;
  const validName = name => typeof name === 'string' && name.trim() === name &&
    /^[\p{L}\p{N}\p{M}_ .·-]{1,12}$/u.test(name);
  const saved = room => {
    try { return JSON.parse(localStorage.getItem(storageKey(room))); } catch { return null; }
  };

  // 公开桌面来自同一套规则。联机时，等待回合的玩家也能看自己的牌。
  function project(state, seat) {
    const { players, game, rev } = state;
    const table = game ? court.rules.view(game, seat) : null;
    return { rev, seat, mode: state.mode, diceCount: state.diceCount ?? 4, names: players.map(p => p.name), table };
  }

  function apply(state, seat, move) {
    if (move.type === 'diceCount') {
      if (seat !== 0 || state.game || state.mode !== 'dice' || !court.diceCounts.includes(move.count)) {
        throw Error('仅房主可在开局前选择每人 4–8 枚骰子');
      }
      state.diceCount = move.count;
    } else if (move.type === 'start') {
      if (seat !== 0 || state.game) throw Error('只有房主可以开局');
      state.game = court.rules.start(state.players.length, state.mode, Math.random, state.diceCount);
    } else {
      if (!state.game) throw Error('游戏还未开始');
      if (move.type === 'next' && seat !== 0) throw Error('只有房主可以开启下一轮');
      const actor = move.type === 'next' ? state.game.active : seat;
      state.game = court.rules.act(state.game, actor, move);
    }
  }

  async function open({ room, pin, name, change, mode, first = 0 }) {
    if (!globalThis.crypto?.subtle || !globalThis.mqtt) throw Error('请在支持加密的浏览器中通过 HTTPS 打开游戏。');
    if (room && !validCode(room)) throw Error('请检查房间号。');
    if (pin && !/^[\w-]{87}$/.test(pin)) throw Error('邀请链接无效。');
    const creating = !room;
    if (creating) {
      if (mode !== 'cards' && mode !== 'dice') throw Error('请先选择玩法。');
      room = code();
    }
    let record = creating ? null : saved(room);
    if (record && pin && record.pin !== pin) throw Error('房主身份与上次不同，请核对邀请链接。');
    if (!record) {
      if (!validName(name)) throw Error('昵称限 1–12 个字，可用中英文、数字和简单分隔符。');
      const me = await identity();
      record = { me, name, pin: creating ? me.pub : pin, index: creating ? 0 : first };
      if (creating) record.state = { rev: 0, mode, players: [{ name, pub: me.pub }], game: null };
    }
    const { me, state } = record;
    const host = !!state;
    // 旧存档可能停在裁决选人之后。尚未结算时把决定权还给出牌者。
    const savedGame = state?.game;
    if (savedGame?.phase === 'wheel' && savedGame.result.special === court.JUDGE &&
        savedGame.active !== savedGame.claim.by) {
      savedGame.active = savedGame.claim.by;
      state.rev++;
    }
    const secure = await channel(room, me, host);
    let unlock;
    if (host && globalThis.navigator?.locks) {
      const acquired = await new Promise((resolve, reject) => {
        navigator.locks.request(storageKey(room), { ifAvailable: true }, lock => {
          resolve(!!lock);
          if (lock) return new Promise(done => { unlock = done; });
        }).catch(reject);
      });
      if (!acquired) throw Error('该房间已在另一个标签页打开。');
    }

    let view = host ? project(state, 0) : null;
    let transport, interval, pending, stopped = false, ready = false;
    let epoch, connectedAt, lastReply, lastSent = 0;
    let status = '正在连接房间…', warning = '';
    const requests = new Set();
    const seen = new Map();
    function persist() {
      try { localStorage.setItem(storageKey(room), JSON.stringify(record)); }
      catch { warning = '浏览器无法保存进度，请勿刷新或关闭页面。'; }
    }
    function update() {
      if (!stopped) change({ room, host, pin: record.pin, index: record.index, view, status, warning, busy: !!pending });
    }
    async function send(pub, body) {
      const packet = await secure.seal(pub, body);
      if (ready && !stopped) transport.send(pub, packet);
    }

    // 所有状态更改同步完成。发包前先落盘，并只生成收件人有权查看的内容。
    function commit(replyTo, token) {
      state.rev++;
      persist();
      view = project(state, 0);
      update();
      state.players.forEach(({ pub }, seat) => {
        if (seat) send(pub, { epoch, token: pub === replyTo ? token : null, view: project(state, seat) });
      });
    }
    async function onRequest(packet) {
      const { pub, probe } = packet;
      if (pub === me.pub || typeof pub !== 'string' || pub.length !== 87) return;
      if (typeof probe === 'string' && probe.length === 22) return send(pub, { token: probe, epoch, hello: true });
      const msg = await secure.open(packet);
      if (!ready || stopped || typeof msg.token !== 'string' || msg.token.length !== 22) return;
      const { token, move, rev } = msg;
      if (msg.epoch !== epoch) return send(pub, { token, epoch, hello: true });
      const seat = state.players.findIndex(p => p.pub === pub);
      if (seat < 0) {
        let reason;
        if (state.game) reason = '牌局已开始，无法中途加入。';
        else if (state.players.length >= 4) reason = '房间已满，最多 4 人。';
        else if (!validName(msg.name)) reason = '昵称无效。';
        else if (state.players.some(p => p.name === msg.name)) reason = '昵称已被使用，请换一个。';
        if (reason) return send(pub, { token, epoch, reason });
        if (move) return;
        state.players.push({ name: msg.name, pub });
        seen.set(pub, Date.now());
        commit(pub, token);
        return;
      }
      seen.set(pub, Date.now());
      if (move && rev === state.rev) {
        if (!state.game && move.type === 'leave') {
          state.players.splice(seat, 1);
          seen.delete(pub);
        } else {
          try { apply(state, seat, move); }
          catch { return send(pub, { token, epoch, rejected: true, view: project(state, seat) }); }
        }
        commit(pub, token);
        return;
      }
      // 遗漏、重复、过期的操作只补发新视图，不重复推进回合。
      return send(pub, { token, epoch, view: rev === state.rev ? undefined : project(state, seat) });
    }

    function sync(move) {
      const token = nonce();
      lastSent = Date.now();
      requests.add(token);
      if (requests.size > 8) requests.delete(requests.values().next().value);
      if (!record.pin) {
        transport.send(null, { pub: me.pub, probe: token });
      } else {
        return send(record.pin, { token, epoch, name: record.name, rev: view?.rev ?? -1, move });
      }
    }
    async function onReply(packet) {
      if (record.pin && packet.pub !== record.pin) return;
      const msg = await secure.open(packet);
      if (!ready || stopped || (record.pin && packet.pub !== record.pin)) return;
      const fresh = requests.delete(msg.token);
      if (!fresh && (!view || msg.epoch !== epoch || status)) return;
      if (msg.closed && view?.table?.phase !== 'gameEnd') return end('房主已解散房间。');
      if (msg.hello) {
        if (!fresh) return;
        record.pin = packet.pub;
        epoch = msg.epoch;
        requests.clear();
        return sync(pending);
      }
      if (msg.epoch !== epoch) return;
      if (fresh && msg.reason) return end(msg.reason);
      if (fresh) lastReply = Date.now();
      const changed = msg.view && (!view || msg.view.rev > view.rev);
      if (changed) {
        if (!view) persist();
        view = msg.view;
        pending = null;
      }
      if (msg.rejected && fresh) pending = null;
      if (changed || (fresh && status && view) || msg.rejected) {
        status = '';
        update();
      }
    }

    function connection(ok, index) {
      ready = ok;
      if (stopped || (!status && view?.table?.phase === 'gameEnd')) return;
      connectedAt = Date.now();
      lastReply = 0;
      requests.clear();
      pending = null;
      record.index = index;
      if (ok && host) {
        epoch = nonce();
        seen.clear();
        status = '';
        persist();
      } else {
        status = view ? (host ? '网络已断开，游戏暂停，正在重连…' : '与房主连接中断，游戏暂停，正在重连…') :
          '正在寻找房主，请核对房间号并保持页面打开…';
      }
      update();
      if (ok && !host) sync();
    }

    function tick() {
      if (!ready || stopped || view?.table?.phase === 'gameEnd') return;
      const now = Date.now();
      if (host) {
        // 大厅中自动收回离线座位，开局后固定身份，保留断线玩家的手牌。
        if (!state.game) {
          const length = state.players.length;
          state.players = state.players.filter((p, i) => !i || now - (seen.get(p.pub) || connectedAt) < 45000);
          if (length !== state.players.length) commit();
        }
      } else if (now - (lastReply || connectedAt) > (lastReply ? 12000 : 6200)) {
        transport.retry();
      } else if (now - lastSent >= 2900) {
        sync(pending);
      }
    }
    function close() {
      stopped = true;
      ready = false;
      clearInterval(interval);
      transport.close();
      unlock?.();
      globalThis.removeEventListener?.('offline', offline);
      globalThis.removeEventListener?.('online', online);
      globalThis.removeEventListener?.('pageshow', resume);
    }
    function end(reason) {
      close();
      try { localStorage.removeItem(storageKey(room)); } catch {}
      change({ reason });
    }
    const offline = () => transport.retry(false);
    const online = () => { if (!ready) transport.retry(false); };
    const resume = event => { if (event.persisted) transport.retry(false); };
    globalThis.addEventListener?.('offline', offline);
    globalThis.addEventListener?.('online', online);
    globalThis.addEventListener?.('pageshow', resume);
    transport = court.relay({
      topic: secure.topic, id: me.pub, host, first: record.index, status: connection,
      receive(packet) {
        if (!ready || stopped || !packet) return;
        (host ? onRequest(packet) : onReply(packet)).catch(() => { /* 丢弃认证失败和格式错误的包 */ });
      }
    });
    interval = setInterval(tick, 1000);
    update();
    return {
      room, close,
      dispatch(move) {
        if (!ready || status || pending || !view || stopped) return;
        if (host) {
          apply(state, 0, move);
          commit();
        } else {
          pending = move;
          update();
          sync(move);
        }
      },
      async leave() {
        if (ready && host) {
          await Promise.all(state.players.slice(1).map(p => send(p.pub, { epoch, closed: true })));
        } else if (ready && view && !view.table) {
          await sync({ type: 'leave' });
        }
        close();
        if (host || !view?.table || view.table.phase === 'gameEnd') {
          try { localStorage.removeItem(storageKey(room)); } catch {}
        }
      }
    };
  }

  court.online = { open, saved, validCode };
})(globalThis.Midnight);
