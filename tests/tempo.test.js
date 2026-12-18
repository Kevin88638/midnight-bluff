const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/rules.js');
require('../js/bots.js');
const {bots,rules} = globalThis.Midnight;
const random = seed => () => (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;

// 只使用决策阶段可见的局面。三种性格面对相同的四种局面，分别创建 200 场、每场取 10 次样本。
function situation(label) {
  const s=rules.start(label==='决胜' ? 2 : 3,'cards',random(8));
  s.target=0;
  s.players[1].hand=[0,1,2,0,3];
  s.players[0].hand=[1,2,0,2,3];
  if (label==='开局') s.active=1;
  else {
    rules.act(s,0,{type:'play',indices:[0,1]});
    if (label==='决胜') {
      s.round=8;
      s.players[1].shots=5;
      s.players[1].resetAt=1;
    }
    if (label==='必验') s.players[0].hand=s.players[2].hand=[];
  }
  return rules.view(s,1);
}

const mean = list => list.reduce((sum,x)=>sum+x,0)/list.length;
function report(title,list) {
  list.sort((a,b)=>a-b);
  const at = p => list[Math.floor(list.length*p)];
  assert.ok(list[0]>=1500 && list.at(-1)<=15000);
  const seconds = xs=>xs.map(n=>(n/1000).toFixed(2)).join(' / ');
  console.log(title, list.length, '平均、P10、P50、P90（秒）', seconds([mean(list),at(.1),at(.5),at(.9)]));
}

test('机器人在明确、普通、推理、决胜局面的用时分布不同，且有快慢变化',()=>{
  const labels=['必验','开局','推理','决胜'];
  const averages=bots.profiles.map(profile=>labels.map(label=>{
    const rng=random(3271), times=[], t=situation(label);
    for(let j=0;j<200;j++){
      const mind=bots.create(profile,rng);
      for(let i=0;i<10;i++) times.push(mind.plan(t).ms);
    }
    report(profile.name+label,times);
    if(label==='必验') assert.ok(times.at(-1)<=3000);
    else {
      assert.ok(times.some(x=>x>12000) && times.filter(x=>x>12000).length<times.length*.035);
      assert.ok(new Set(times).size>times.length*.65);
    }
    return mean(times);
  }));
  for (const [clear,ordinary,inference,final] of averages) {
    assert.ok(clear < ordinary && ordinary < inference && inference < final);
  }
  assert.ok(averages[1][1]<averages[0][1] && averages[0][1]<averages[2][1]);
  assert.ok(averages[2][3]>averages[0][3] && averages[0][3]>averages[1][3]);
});

test('相同局面下真牌和诈唬都有快出和慢出',()=>{
  const t=situation('开局');
  for(const profile of bots.profiles){
    const m=bots.create(profile,random(91)), truth=[], fake=[];
    for(let i=0;i<3500;i++){
      const {move,ms}=m.plan(t);
      const honest=move.indices.every(j=>rules.matchesCard(t.hand[j],t.target,move.indices.length));
      (honest?truth:fake).push(ms);
    }
    for (const times of [truth,fake]) {
      assert.ok(times.some(x=>x<=3000) && times.some(x=>x>=7000));
    }
    assert.ok(Math.abs(mean(truth)-mean(fake))<500);
  }
});
