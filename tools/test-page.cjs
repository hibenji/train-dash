const p=require('puppeteer-core');const which=process.argv[2];(async()=>{const S=process.env.SP,w=ms=>new Promise(r=>setTimeout(r,ms));
const b=await p.launch({executablePath:'/usr/bin/google-chrome-stable',headless:'new',args:['--use-angle=gl','--enable-gpu','--ignore-gpu-blocklist','--no-first-run']});
const g=await b.newPage();let errs=0,ext=0;g.on('console',e=>['error','warn'].includes(e.type())&&++errs<4&&console.log(which,e.text().slice(0,300)));g.on('pageerror',e=>{errs++;console.log(which,'ERR',e.message)});g.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:8931')&&!/^(data|blob):/.test(r.url()))ext++});
const m=which=='phone';await g.setViewport(m?{width:390,height:844,isMobile:true,hasTouch:true}:{width:1440,height:860});await g.goto('http://127.0.0.1:8931/flow'+(which=='live'?'?still=1':'?demo=1&still=1'));await w(2500);
const I=()=>g.evaluate(()=>__flow.inside()),ok=(n,v)=>console.log(which,v?'PASS':'FAIL',n),scr=n=>g.screenshot({path:`${S}/a-${n}.png`});
const until=async(f,ms)=>{const t=Date.now();while(Date.now()-t<ms){if(await f())return true;await w(150)}return false};
if(which=='desk'){
 await g.evaluate(()=>{const c=document.querySelector('canvas');window.__blk=0});
 // zoom in with the wheel at the window label
 const L=await g.evaluate(()=>{const e=[...document.querySelectorAll('.lab')].find(e=>e.textContent=='Our table'),r=e.getBoundingClientRect();return [r.x+r.width/2,r.y-14]});
 await g.mouse.move(...L);for(let i=0;i<70&&!(await I());i++){await g.mouse.wheel({deltaY:-160});await w(60)}ok('zoom in enters',await until(I,3000));await w(4800);await scr('over');
 await g.mouse.move(700,500);for(let i=0;i<60&&(await I());i++){await g.mouse.wheel({deltaY:160});await w(60)}ok('zoom out leaves',await until(async()=>!(await I()),4500));await w(4500);ok('stays outside',!(await I()));await scr('out');
 const L2=await g.evaluate(()=>{const e=[...document.querySelectorAll('.lab')].find(e=>e.textContent=='Our table'),r=e.getBoundingClientRect();return [r.x+r.width/2,r.y-14]});
 console.log('window at',L2);await g.mouse.click(...L2);ok('click window enters',await until(I,4500));await w(4000);
 await g.mouse.click(905,560);await w(300);
 await g.keyboard.press('Escape');await w(1500);if(await I()){await g.keyboard.press('Escape')}ok('Esc leaves',await until(async()=>!(await I()),4500));
}
if(which=='ride'){await g.evaluate(()=>__flow.setFocus(1));await w(1500);await g.click('#ride');for(let i=0;i<9;i++){await w(i<5?1700:1100);await scr('r'+i)}const t=Date.now();ok('ride ends at table',await until(I,16000));await w(3800);ok('riding class cleared',!(await g.evaluate(()=>document.body.classList.contains('riding'))));
 // laptops by clicking their labels' position
 for(const [k,n] of [['Laptop','lapL'],['Laptop 2','lapR']]){const c=await g.evaluate(k=>{const e=[...document.querySelectorAll('.lab')].filter(e=>e.textContent==k&&e.getBoundingClientRect().width&&getComputedStyle(e).opacity>0).pop(),r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]},k);const c0=await g.evaluate(()=>__flow.cam2.position.x);await g.mouse.click(c[0]+(k=='Laptop'?25:-25),c[1]+(k=='Laptop'?60:83));await w(2300);const c1=await g.evaluate(()=>__flow.cam2.position.x);ok('click '+k,Math.abs(c1-c0)>1.5);await scr(n);await g.click('#reset');await w(2600)}
 await g.click('#ride');ok('ride from table goes outside',await until(()=>g.evaluate(()=>!__flow.inside()&&!!__flow.ride()),6000));await g.keyboard.press('Escape');await w(500);await g.click('#train');await w(2000);await scr('train')}
if(m){await g.tap('#table');ok('enter',await until(I,5000));await w(4000);await scr('phone');await g.tap('#chips button:nth-child(2)');await w(2000);await scr('phone2');await g.tap('#table');await w(5200);ok('leave',!(await I()));await scr('phone3')}
if(which=='live'){await g.click('#table');for(let i=0;i<12;i++){await scr('f'+String(i).padStart(2,'0'));await w(120)}await until(I,5000);await w(4000);await scr('live')}
ok('no errors, '+ext+' outside requests',!errs&&!ext);await b.close()})().catch(e=>{console.log(which,'FAIL',e.message);process.exit(1)});
