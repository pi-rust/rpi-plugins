function scalar(num,raw) {
  if(!Number.isFinite(num)||Object.is(num,-0)||(Number.isInteger(num)&&!Number.isSafeInteger(num)))
    throw Error('不支持非有限数、负零或不安全整数，请改用字符串。');
  const normalized=s=>{
    const m=/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
    if(!m) throw Error('请使用十进制数字或带引号的字符串。');
    const digits=(m[2]+(m[3]||'')).replace(/^0+/,'');
    if(!digits) return '0';
    const base=digits.replace(/0+$/,'');
    return (m[1]==='-'?'-':'')+base+'e'+(Number(m[4]||0)-(m[3]||'').length+digits.length-base.length);
  };
  if(normalized(raw)!==normalized(String(num))) throw Error('数字转换会损失精度，请改用字符串。');
}
function parseJSON(input) {
  const value=JSON.parse(input);
  const stack=[];
  for(const match of input.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    const s=match[0];
    if(s==='{'||s==='[') {
      if(stack.length>=48) throw Error('最多支持 48 层。');
      stack.push(new Set());
    } else if(s==='}'||s===']') stack.pop();
    else if(s[0]!=='"') scalar(Number(s),s);
    else if(/^\s*:/.test(input.slice(match.index+s.length))) {
      const key=JSON.parse(s), keys=stack.at(-1);
      if(keys.has(key)) throw Error('重复键 '+JSON.stringify(key));
      keys.add(key);
    }
  }
  return value;
}
