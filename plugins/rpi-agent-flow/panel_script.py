"""Encode the bundled panel script as a self-contained static LZ stream.

Only the local esbuild output is encoded. The decoder takes a fixed string
literal and never reads from storage, the host bridge or the network.
"""
import base64
from collections import defaultdict, deque


def compress(data):
    """Literal runs of 1..128 bytes or 3..130 bytes copied from a 16-bit distance."""
    out = bytearray()
    seen = defaultdict(lambda: deque(maxlen=64))
    i = start = 0

    def flush():
        for at in range(start, i, 128):
            part = data[at:min(i, at + 128)]
            out.append(len(part) - 1)
            out.extend(part)

    while i < len(data):
        length = distance = 0
        for j in reversed(seen[data[i:i + 4]]):
            if i - j > 65535:
                break
            n = 0
            while n < 130 and i + n < len(data) and data[j + n] == data[i + n]:
                n += 1
            if n > length:
                length, distance = n, i - j
            if n == 130:
                break
        if length >= 4:
            flush()
            out.extend((length + 125, distance >> 8, distance & 255))
            start = i + length
        for j in range(i, i + max(1, length)):
            seen[data[j:j + 4]].append(j)
        i += max(1, length)
    flush()
    return bytes(out)


def packaged_script(source):
    # Synchronous startup also works on older WebKit without DecompressionStream.
    data = source.encode('utf-8')
    literal = base64.b64encode(compress(data)).decode('ascii')
    return ('(()=>{const input=atob("' + literal + '"),out=new Uint8Array(' + str(len(data)) + ');'
            'let i=0,j=0;const read=()=>input.charCodeAt(i++);'
            'while(i<input.length){let n=read();if(n<128){do{out[j++]=read()}while(n--)}'
            'else{let d=read()*256+read();for(n-=125;n--;j++)out[j]=out[j-d]}}'
            'if(j!==out.length)throw Error("Incomplete panel script");'
            'const tag=document.createElement("script");tag.textContent=new TextDecoder("utf-8",{fatal:true}).decode(out);document.head.append(tag)})();')


def deflated_script(source):
    """The component announces readiness only after its static script is loaded."""
    import zlib
    data = source.encode('utf-8')
    literal = base64.b64encode(zlib.compress(data, 9)).decode('ascii')
    return ('(async()=>{try{const data=Uint8Array.from(atob("' + literal + '"),c=>c.charCodeAt(0));'
            'const bytes=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();'
            'if(bytes.byteLength!==' + str(len(data)) + ')throw Error();'
            'const tag=document.createElement("script");tag.textContent=new TextDecoder("utf-8",{fatal:true}).decode(bytes);'
            'document.head.append(tag)}catch{document.body.textContent="无法加载收件箱，请检查系统 WebKit 是否支持 DecompressionStream。"}})();')
