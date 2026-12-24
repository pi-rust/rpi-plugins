function split(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g)||[];
}
// Exact LCS for bounded changed regions. For large changes retain every line in two blocks.
function diff(a,b) {
  let i=0,j=0,endA=a.length,endB=b.length;
  const output=[];
  function emit(type) {
    const left=type!=='plus',right=type!=='minus';
    output.push([type,left?i+1:'',right?j+1:'',left?a[i]:b[j]]);
    if(left)i++;
    if(right)j++;
  }
  while(i<endA&&j<endB&&a[i]===b[j]) emit('same');
  while(i<endA&&j<endB&&a[endA-1]===b[endB-1]) {endA--;endB--}
  const width=endB-j+1, origin=i, cells=(endA-i+1)*width;
  const coarse=cells>2000000;
  if(!coarse) {
    const grid=new Uint32Array(cells);
    for(let x=endA-1;x>=origin;x--) for(let y=endB-1;y>=origin;y--) {
      const p=(x-origin)*width+y-origin;
      grid[p]=a[x]===b[y]?1+grid[p+width+1]:Math.max(grid[p+width],grid[p+1]);
    }
    while(i<endA&&j<endB){
      const p=(i-origin)*width+j-origin;
      emit(a[i]===b[j]?'same':grid[p+width]>=grid[p+1]?'minus':'plus');
    }
  }
  while(i<endA)emit('minus');
  while(j<endB)emit('plus');
  while(i<a.length)emit('same');
  return {output,coarse};
}
// Half-open base ranges. Touching insertions are grouped conservatively.
function edits(base,side,source) {
  const {output,coarse}=diff(base,side), chunks=[];
  let pos=0, current;
  for(const [type,,,text] of output) {
    if(type==='same'){pos++;current=null;continue}
    if(!current){
      current={start:pos,end:pos,source,lines:[]};
      chunks.push(current);
    }
    if(type==='minus')current.end=++pos;
    else current.lines.push(text);
  }
  return {chunks,coarse};
}
function mergePlan(baseText,leftText,rightText){
  const base=split(baseText), left=edits(base,split(leftText),'left'), right=edits(base,split(rightText),'right');
  const chunks=left.chunks.concat(right.chunks).sort((a,b)=>a.start-b.start||a.end-b.end);
  const blocks=[];
  let cursor=0, conflicts=0;
  for(let i=0;i<chunks.length;){
    const first=chunks[i++], start=first.start, group=[first];
    let end=first.end;
    while(i<chunks.length){
      const next=chunks[i];
      if(next.start>end || (next.start===end && next.end>next.start && end>start))break;
      group.push(next);end=Math.max(end,next.end);i++;
    }
    if(cursor<start)blocks.push({text:base.slice(cursor,start).join('')});
    const original=base.slice(start,end).join('');
    const apply=source=>{
      let index=start, output=[];
      for(const part of group)if(part.source===source){
        output.push(base.slice(index,part.start).join(''),part.lines.join(''));
        index=part.end;
      }
      return output.join('')+base.slice(index,end).join('');
    };
    const a=apply('left'),b=apply('right');
    if(a===b||a===original||b===original)blocks.push({text:a===original?b:a});
    else blocks.push({conflict:++conflicts,base:original,left:a,right:b,start,end});
    cursor=end;
  }
  blocks.push({text:base.slice(cursor).join('')});
  return {blocks,conflicts,coarse:left.coarse||right.coarse};
}
function resolved(plan){
  if(plan.blocks.some(b=>b.conflict&&!['base','left','right'].includes(b.choice)))return null;
  return plan.blocks.map(b=>b.conflict?b[b.choice]:b.text).join('');
}
