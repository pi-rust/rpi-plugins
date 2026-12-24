// Test the exact code inlined into the desktop panel.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {mergePlan,resolved,diff,split}=require('node:vm').runInNewContext(
  fs.readFileSync(require.resolve('../../scripts/panel/merge.js'),'utf8')+'\n;({mergePlan,resolved,diff,split})');
const values=['','\n','x','x\n','x\r\n','x\ny\n','y\nx\n','y\n','x\nx\n','x\ny','y\ny\nx'];
const solve=(a,b,c,choice)=>{
  const plan=mergePlan(a,b,c);
  if(plan.conflicts)assert.equal(resolved(plan),null);
  for(const block of plan.blocks)if(block.conflict)block.choice=choice;
  return resolved(plan);
};
for(const a of values)for(const b of values){
  assert.equal(solve(a,b,a),b);
  assert.equal(solve(a,a,b),b);
  assert.equal(solve(a,b,b),b);
  const rows=diff(split(a),split(b)).output;
  assert.equal(rows.filter(r=>r[1]).map(r=>r[3]).join(''),a);
  assert.equal(rows.filter(r=>r[2]).map(r=>r[3]).join(''),b);
  for(const c of values){
    assert.equal(solve(a,b,c,'left'),solve(a,c,b,'right'));
    assert.equal(solve(a,b,c,'base'),solve(a,c,b,'base'));
  }
}
assert.equal(solve('1\n2\n3','X\n2\n3','1\nY\n3'),'X\nY\n3');
assert.equal(solve('1\n2\n3','2\n3','1\n2\n4'),'2\n4');
assert.equal(solve('x\n','a\nx\n','b\nx\n','left'),'a\nx\n');
assert.equal(solve('x\n','','y\n','right'),'y\n');
assert.equal(solve('x\n','','y\n','left'),'');
assert.equal(solve('a\nb','x\na\nb','a\nb\ny'),'x\na\nb\ny');
assert.equal(solve('','x','y','base'),'');
assert(mergePlan('x\n'.repeat(1800),'a\n'.repeat(1800),'b\n'.repeat(1800)).coarse);
console.log('Two-way reconstruction and three-way symmetry passed',values.length**3,'triples');
