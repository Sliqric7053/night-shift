// The ride recordings contain actual input transitions, not injected states.
export function replay(c,tape,observe,{stride=2,end=18000}={}){
  const s=c.start(c.newRun());
  let cursor=0,steer=0,brake=0;
  observe(s,false);
  while(s.phase==='running'&&s.steps<end){
    let pulse=0;
    if(tape[cursor]?.[0]===s.steps)[,steer,pulse,brake]=tape[cursor++];
    if(tape[cursor]?.[0]<s.steps)throw Error('out-of-order input');
    c.tick(s,1/c.HZ,{steer,pulse,brake});
    if(s.steps%stride===0||s.phase==='finished')observe(s,!!brake);
  }
  return s;
}
