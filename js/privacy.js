(function (court) {
  'use strict';

  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const utf8 = new TextEncoder();
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const decode = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const random = n => crypto.getRandomValues(new Uint8Array(n));
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = () => Array.from(random(10), b => alphabet[b % 32]).join('');
  const validCode = value => typeof value === 'string' && /^[A-HJ-NP-Z2-9]{10}$/.test(value);

  async function identity() {
    const pair = await crypto.subtle.generateKey(curve, true, ['deriveKey']);
    return {
      pub: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
      priv: await crypto.subtle.exportKey('jwk', pair.privateKey)
    };
  }

  // 每个房间使用独立身份。房间号不放进公开主题，作为附加认证数据参与验证。
  async function channel(room, me, host) {
    const topic = 'midnight-bluff/v3/' + encode(await crypto.subtle.digest('SHA-256', utf8.encode(room)));
    const secret = await crypto.subtle.importKey('jwk', me.priv, curve, false, ['deriveKey']);
    const keys = new Map();
    async function shared(peer) {
      if (keys.has(peer)) return keys.get(peer);
      if (typeof peer !== 'string' || peer.length !== 87 || peer === me.pub) throw Error();
      const bytes = decode(peer);
      if (bytes[0] !== 4 || encode(bytes) !== peer) throw Error();
      const pub = await crypto.subtle.importKey('raw', bytes, curve, false, []);
      const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, secret,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      if (keys.size >= 8) keys.delete(keys.keys().next().value);
      keys.set(peer, key);
      return key;
    }
    function params(from, to, iv, outgoing) {
      const direction = host === outgoing ? 'down' : 'up';
      return { name: 'AES-GCM', iv, additionalData: utf8.encode([topic, room, direction, from, to].join('|')) };
    }
    return {
      topic,
      async seal(to, data) {
        const iv = random(12);
        const text = utf8.encode(JSON.stringify(data));
        const encrypted = await crypto.subtle.encrypt(params(me.pub, to, iv, true), await shared(to), text);
        return { pub: me.pub, iv: encode(iv), box: encode(encrypted) };
      },
      async open({ pub, iv, box }) {
        if (typeof iv !== 'string' || iv.length !== 16 || typeof box !== 'string') throw Error();
        const bytes = await crypto.subtle.decrypt(params(pub, me.pub, decode(iv), false), await shared(pub), decode(box));
        return JSON.parse(new TextDecoder().decode(bytes));
      }
    };
  }

  court.privacy = { identity, channel, code, validCode, nonce: () => encode(random(16)) };
})(globalThis.Midnight);
