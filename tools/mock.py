import json,math,random,time,sys
from http.server import *
R=json.load(__import__("urllib.request").request.urlopen("http://10.77.0.1/api/state"))
K=["eth0","wlan1","android","iphone"];now=time.time();h=[]
for i in range(900):
    t=now-(899-i)*2;f=lambda b,p:max(0,b*(1+.5*math.sin(i/p)+random.uniform(-.15,.15)))
    d={"eth0":f(28e6,40),"wlan1":f(6e6,17) if not 860<i<880 else 0,"android":f(14e6,25),"iphone":0}
    h.append({"t":t,"d":d,"u":{k:v/7 for k,v in d.items()},"r":{"eth0":f(38,30),"wlan1":f(85,12) if not 860<i<880 else None,"android":f(52,20),"iphone":None}})
for k in K:
    l=R["links"][k];a=k!="iphone"
    l.update(present=a,carrier=a,path="active" if a else "closed",rtt=h[-1]["r"][k],loss=.4 if a else None,down=h[-1]["d"][k],up=h[-1]["u"][k],used_down=1.8e9 if a else 0,used_up=2.1e8 if a else 0)
R.update(login=False,zone="hotspot",wifi={"ssid":"Train guest Wi-Fi","signal":-67},devices=[{"mac":"dd","ip":"10.77.0.9","name":"Galaxy","down":1e7,"up":1e6,"seconds":9,"signal":-50},{"mac":"cc","ip":"10.77.0.8","name":"iPhone","down":1e8,"up":1e6,"seconds":9,"signal":-50},{"mac":"aa","ip":"10.77.0.23","name":"laptop","signal":-48,"down":9.2e8,"up":7e7,"seconds":4300}],last=h[-1])
import os,sys,importlib.util
sys.dont_write_bytecode=True
_s=importlib.util.spec_from_file_location('srv','server.py');srv=importlib.util.module_from_spec(_s);_s.loader.exec_module(srv);srv.load_places()
R["trip"]=srv.trip_info(json.load(open('tools/trip.json')) if os.path.exists('tools/trip.json') else {})
for i,p in enumerate(h): p["p"]=[46.80+.195*i/899,13.47-.30*(i/899)**.6]
N={"name":"Obervellach","country":"AT","km":5.6}
R["train"]={"name":"ICE 116","kmh":98.8,"fix":True,"lat":46.995,"lon":13.170,"near":N}
R["rail"]={"limit":100,"line":"Tauernbahn","ref":"220 01","tunnel":None,"bridge":None,"next":{"limit":80,"km":2.4},"tunnel_left":None,"tunnel_next":None,"profile":[[0,100],[2.4,80,47.01,13.165]],"profile_km":20}
R["gps"]={"fix":True,"heard":8,"sats":7,"lat":46.9951,"lon":13.1702,"kmh":98.1,"alt":712,"near":N} if os.environ.get("FIX")=="1" else {"fix":False,"heard":0,"lat":None,"lon":None,"kmh":None}
class H(BaseHTTPRequestHandler):
    def log_message(s,*a):pass
    def do_GET(s):
        if s.path=="/api/live":
            s.send_response(200);s.send_header("Content-Type","text/event-stream");s.end_headers()
            try:
                while 1:
                    v=150+time.time()%40;s.wfile.write(("data: %s\n\n"%json.dumps({"train":dict(R["train"],kmh=v),"gps":dict(R["gps"],kmh=v+1 if R["gps"]["fix"] else None)})).encode());time.sleep(.25)
            except OSError:return
        p=s.path.split("?")[0]; b=open({"/flow":"flow.html","/flow.js":"flow.js","/map.json":"map.json","/limits.json":"limits.json"}.get(p,"index.html"),"rb").read() if s.path[:5]!="/api/" else json.dumps(h if "history" in s.path else R).encode()
        if s.path[:5]!="/api/" and "tab=" in s.path: b=b.replace(b"poll();setInterval",b"poll().then(()=>show('"+s.path.split("tab=")[1].encode()+b"'));setInterval")
        s.send_response(200);s.send_header("Content-Type",("text/javascript" if p=="/flow.js" else "text/html") if s.path[:5]!="/api/" else "application/json");s.end_headers();s.wfile.write(b)
ThreadingHTTPServer(("127.0.0.1",8931),H).serve_forever()
