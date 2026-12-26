import zipfile,struct,json,csv,math,sys
B=(5.0,45.0,19.2,55.6)  # lon0 lat0 lon1 lat1
def shp(name):
    z=zipfile.ZipFile('ne/%s.zip'%name); s=z.read(name+'.shp'); d=z.read(name+'.dbf')
    n,hl,rl=struct.unpack('<IHH',d[4:12]); F=[];o=32;p=1
    while d[o]!=13: F.append((d[o:o+11].split(b'\0')[0].decode().lower(),p,d[o+16]));p+=d[o+16];o+=32
    i=100;k=0
    while i<len(s):
        L=struct.unpack('>I',s[i+4:i+8])[0]*2; r=s[i+8:i+8+L]; i+=8+L; rec=d[hl+k*rl:hl+k*rl+rl]; k+=1
        if struct.unpack('<I',r[:4])[0] not in(3,5,13,15): continue
        bb=struct.unpack('<4d',r[4:36])
        if bb[0]>B[2] or bb[2]<B[0] or bb[1]>B[3] or bb[3]<B[1]: continue
        np_,nt=struct.unpack('<II',r[36:44]); parts=list(struct.unpack('<%dI'%np_,r[44:44+4*np_]))+[nt]; q=44+4*np_
        pts=struct.unpack('<%dd'%(2*nt),r[q:q+16*nt]); at={f:rec[a:a+l].decode('utf8','ignore').strip() for f,a,l in F}
        yield at,[[(pts[2*j],pts[2*j+1]) for j in range(a,b)] for a,b in zip(parts,parts[1:])]
def dp(p,e):
    if len(p)<3: return p
    a,b=p[0],p[-1];k=math.cos(math.radians(a[1]));dx,dy=(b[0]-a[0])*k,b[1]-a[1];L=math.hypot(dx,dy);m,mi=0,0
    for i in range(1,len(p)-1):
        x,y=(p[i][0]-a[0])*k,p[i][1]-a[1]; d=abs(x*dy-y*dx)/L if L else math.hypot(x,y)
        if d>m:m,mi=d,i
    return [a,b] if m<e else dp(p[:mi+1],e)[:-1]+dp(p[mi:],e)
def line(parts,e,closed=False):
    out=[]
    for p in parts:
        runs=[p] if closed else []
        if not closed:
            r=[]
            for q in p:
                if B[0]-.3<q[0]<B[2]+.3 and B[1]-.3<q[1]<B[3]+.3: r.append(q)
                elif r: runs.append(r);r=[]
            if r: runs.append(r)
        for r in runs:
            if len(r)<2: continue
            if closed:
                h=len(r)//2; r=dp(r[:h+1],e)[:-1]+dp(r[h:],e)
                xs=[a[0] for a in r];ys=[a[1] for a in r]
                if len(r)<4 or max(xs)<B[0] or min(xs)>B[2] or max(ys)<B[1] or min(ys)>B[3]: continue
            else: r=dp(r,e)
            c=[round(v*2000) for a in r for v in a]
            out.append(c[:2]+[c[i]-c[i-2] for i in range(2,len(c))])
    return out
sys.setrecursionlimit(20000)
M={}
M['rail']=[l for a,p in shp('ne_10m_railroads') for l in line(p,.0012)]
M['border']=[l for a,p in shp('ne_10m_admin_0_boundary_lines_land') for l in line(p,.002)]
M['river']=[l for n in('ne_10m_rivers_lake_centerlines','ne_10m_rivers_europe') for a,p in shp(n) for l in line(p,.002)]
M['lake']=[l for n in('ne_10m_lakes','ne_10m_lakes_europe') for a,p in shp(n) for l in line(p,.0015,True)]
M['coast']=[l for a,p in shp('ne_10m_coastline') for l in line(p,.003)]
M['urban']=[l for a,p in shp('ne_10m_urban_areas') for l in line(p,.004,True)]
# towns with population, for labels
z=zipfile.ZipFile('c.zip');T=[]
for l in z.read('cities500.txt').decode().splitlines():
    f=l.split('\t');la,lo,pop=float(f[4]),float(f[5]),int(f[14])
    if B[0]<lo<B[2] and B[1]<la<B[3] and f[6]=='P' and f[7] not in('PPLX','PPLH','PPLQ','PPLW') and pop>=(500 if f[8] in('DE','AT','CH','LI','LU') else 3000): T.append([f[1],round(lo*2000),round(la*2000),pop])
T.sort(key=lambda t:-t[3]);M['town']=T
json.dump(M,open('map.json','w'),separators=(',',':'),ensure_ascii=False)
print({k:len(v) for k,v in M.items()})
S={}
for r in csv.DictReader(open('ne/st.csv',encoding='utf8'),delimiter=';'):
    if r['db_id'] and r['latitude'] and r['country'] in('DE','AT','CH','NL','BE','FR','DK','CZ','LU','IT','PL','HU','SI','LI'): S[r['db_id']]='%s\t%.5f\t%.5f'%(r['db_id'],float(r['latitude']),float(r['longitude']))
open('stations.tsv','w').write('\n'.join(S.values())+'\n');print(len(S))
