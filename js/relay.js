(function (court) {
  'use strict';

  const brokers = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];

  // 房主在一条线路上等候。客人只有收到房主的有效回应，才会留在该线路。
  court.relay = function ({ topic, host, id, first, receive, status }) {
    const up = topic + '/up';
    const down = pub => topic + '/to/' + pub;
    let client, timer, deadline, connected = false, stopped = false;
    let index = brokers[first] ? first : 0;
    function drop() {
      clearTimeout(timer);
      clearTimeout(deadline);
      const old = client;
      client = null;
      connected = false;
      if (old) old.end(true);
    }
    function retry(rotate = true) {
      drop();
      if (stopped) return;
      if (rotate) index = (index + 1) % brokers.length;
      status(false, index);
      timer = setTimeout(connect, 850);
    }
    function connect() {
      if (stopped) return;
      if (navigator.onLine === false) {
        timer = setTimeout(connect, 2000);
        return;
      }
      let link;
      try {
        link = mqtt.connect(brokers[index], {
          clean: true, keepalive: 10, connectTimeout: 5500, reconnectPeriod: 0, queueQoSZero: false
        });
      } catch { retry(); return; }
      client = link;
      const failed = () => { if (link === client) retry(); };
      deadline = setTimeout(failed, 7000);
      link.on('error', failed);
      link.on('close', failed);
      link.on('message', (path, data, packet) => {
        if (link !== client || !connected || packet.retain || data.length > 16384 ||
            path !== (host ? up : down(id))) return;
        try { receive(JSON.parse(data.toString())); } catch { /* 忽略无关消息 */ }
      });
      link.on('connect', () => {
        link.subscribe(host ? up : down(id), { qos: 1 }, (error, grants) => {
          if (link !== client) return;
          if (error || !grants?.length || grants[0].qos >= 128) return failed();
          clearTimeout(deadline);
          connected = true;
          status(true, index);
        });
      });
    }
    timer = setTimeout(connect, 0);
    return {
      send(to, packet) {
        if (connected && client.connected) {
          client.publish(host ? down(to) : up, JSON.stringify(packet), { qos: 1, retain: false });
        }
      },
      retry,
      close() { stopped = true; drop(); }
    };
  };
})(globalThis.Midnight);
