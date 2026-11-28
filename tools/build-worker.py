import json,os,sys
src=sys.argv[1]; out=sys.argv[2]
types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'}
files={}
for f in sorted(os.listdir(src)):
    ext=os.path.splitext(f)[1]
    if ext not in types: continue
    files['/'+f]=[types[ext],open(os.path.join(src,f),encoding='utf-8').read()]
files['/']=files['/index.html']
js="const FILES="+json.dumps(files,ensure_ascii=False)+""";
const SEC={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
export default {async fetch(request){
  const url=new URL(request.url);
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});
  const hit=FILES[url.pathname];
  if(!hit){
    if(request.headers.get('accept')?.includes('text/html'))return new Response(FILES['/'][1],{headers:{'content-type':FILES['/'][0],'cache-control':'no-cache',...SEC}});
    return new Response('Not found',{status:404,headers:SEC});
  }
  return new Response(request.method==='HEAD'?null:hit[1],{headers:{'content-type':hit[0],'cache-control':'no-cache',...SEC}});
}};
"""
open(out,'w',encoding='utf-8').write(js)
print(len(js.encode()),'bytes')
