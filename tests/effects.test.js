const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'js', 'effects.js'), 'utf8');

// 逐帧推进虚拟时钟，记录画面状态和音效事件，不需要浏览器或扬声器。
function scene({ count=3, honest=false, spared=false, reduced=false } = {}) {
  const sounds = [], stages = new Set(), flips = [];
  const game = { sfx: new Proxy({}, {
    get(_, key) { return arg => sounds.push([key,arg]); }
  }) };
  let frame, done = 0, hide;
  const document = { hidden:false, addEventListener(_,f) { hide=f; } };
  vm.runInNewContext(source, {
    Midnight:game, document, matchMedia:()=>({matches:reduced}), performance:{ now:()=>0 },
    requestAnimationFrame(f) { frame=f; }, cancelAnimationFrame() { frame=null; }
  });
  const cards = Array.from({length:count}, (_, i)=>({
    classList:{add(){flips.push(i);}}, setAttribute(){}, removeAttribute(){}
  }));
  const film = {
    isConnected:true, classList:{add(name){stages.add(name);}},
    querySelectorAll(){return cards;}, querySelector(){return {getContext:()=>null};}
  };
  game.effects.animate(film,{honest},()=>done++,count===0?{spared}:null);
  return { at:ms=>frame?.(ms), stop:game.effects.stop, done:()=>done, sounds, stages, flips,
    hide(){ document.hidden=true;hide(); } };
}

test('先逐张翻牌，验牌后等待，再播放质疑提示与心跳，最后揭晓', () => {
  const a = scene();
  a.at(225); assert.deepEqual(a.flips,[0]);
  a.at(725); assert.deepEqual(a.flips,[0,1]);
  a.at(1225); assert.deepEqual(a.flips,[0,1,2]);
  a.at(2320); assert.deepEqual([...a.stages],['running']);
  a.at(2600); assert.deepEqual([...a.stages],['running','graded']);
  a.at(3450); assert.equal(a.sounds.length,3);
  a.at(3650); assert.deepEqual(a.sounds.at(-1),['verdict',true]);
  a.at(4850); assert.equal(a.done(),1);
  assert.ok(!a.stages.has('tension'));
  assert.ok(!a.sounds.some(s=>s[0]==='impact'));
});

test('本人做出选择后才播放心跳，标记本次结果并结束',()=>{
  const a=scene({count:0});
  a.at(16);assert.ok(a.stages.has('tension'));
  for(const time of [200,990,1640,2040]) a.at(time);
  assert.deepEqual(a.sounds.slice(-4).map(s=>s[0]),['heartbeat','heartbeat','heartbeat','tick']);
  a.at(2700); assert.ok(!a.stages.has('strike')); assert.equal(a.done(),0);
  a.at(2780); assert.deepEqual(a.sounds.at(-1),['impact',false]);
  assert.ok(a.stages.has('strike'));
  a.at(4000); assert.equal(a.done(),1);
});

test('质疑成败和空响、击中由不同字段决定，互不绑定', () => {
  for (const honest of [true,false]) for (const spared of [true,false]) {
    const a=scene({count:1, honest, spared});
    a.at(2700); assert.deepEqual(a.sounds.at(-1),['verdict',!honest]);
    const b=scene({count:0,spared}); b.at(2800); assert.deepEqual(b.sounds.at(-1),['impact',spared]);
    assert.ok(b.stages.has(spared?'safe':'strike'));
  }
});

test('跳过、隐藏、减少动态效果直接收尾，不重复结算或延迟播放声音', () => {
  for (const way of ['stop','hide','reduced']) {
    const a=scene({count:0,reduced:way==='reduced'});
    a.at(1800);
    if (way!=='reduced') a[way]();
    a.stop(); a.at(7600);
    assert.equal(a.done(),1);
    assert.ok(!a.sounds.some(s=>s[0]==='impact'));
  }
});

test('骰盒内四颗骰子分别滚动、逐渐停下，切到后台时停止碰撞声', () => {
  let frame, hide;
  const impacts = [], stages = new Set();
  const document = { hidden:false, addEventListener(_,fn) { hide=fn; } };
  const game = { sfx: { clack(strength,id) { impacts.push({strength,id}); }, cancel() {} } };
  const cubes = Array.from({length:4}, () => ({style:{removeProperty(key){delete this[key];}}}));
  const box = { isConnected:true, querySelectorAll:()=>cubes,
    classList:{add:name=>stages.add(name),remove:name=>stages.delete(name)} };
  vm.runInNewContext(source,{
    Midnight:game, document, matchMedia:()=>({matches:false}), performance:{ now:()=>0 },
    requestAnimationFrame(fn){ frame=fn; }, cancelAnimationFrame(){frame=null;}
  });
  game.effects.shake(box);
  frame(50);
  assert.equal(stages.has('rolling'),true);
  assert.equal(new Set(cubes.map(c=>c.style.transform)).size,4);
  assert.equal(impacts.length,0);
  for(let t=60;t<1560;t+=10)frame?.(t);
  assert.equal(stages.size,0);
  assert.equal(frame,null);
  assert.ok(cubes.every(c=>!c.style.transform));
  for (let id=0;id<4;id++) {
    const hits=impacts.filter(e=>e.id===id);
    assert.ok(hits.length>=3 && hits[0].strength>hits.at(-1).strength);
  }
  game.effects.shake(box);
  frame(120);
  document.hidden=true;
  hide();
  assert.equal(stages.size,0);
  assert.equal(frame,null);
  game.effects.shake(box);
  assert.equal(frame,null);
});
