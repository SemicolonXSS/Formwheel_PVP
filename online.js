import {initializeApp,getApps} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {getAuth,signInAnonymously} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {getDatabase,ref,get,set,onValue,runTransaction} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
const app=getApps()[0]||initializeApp({apiKey:"AIzaSyBreTSe1m0-xlbF4aupnU5isRZCihR25IE",authDomain:"formwheel.firebaseapp.com",databaseURL:"https://formwheel-default-rtdb.firebaseio.com",projectId:"formwheel",appId:"1:431583088241:web:74e0e34ea1e3e1170c55d0"});
const auth=getAuth(app),db=getDatabase(app),ROOT="formwheelV2/pvpRooms/v2",el=id=>document.getElementById(id);
let lastRound=-1;let me=null,code="",host=false,room=null,stopRoom=null,stopInput=null,loop=null,sendLoop=null,state=null,remoteInput={},lastOpponent=0,ended=false;
const status=s=>el("online-status").textContent=s;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),norm=(x,y)=>{let d=Math.hypot(x,y)||1;return{x:x/d,y:y/d}};
const safeCode=v=>/^[A-HJ-NP-Z2-9]{6}$/.test(v);
const skillOk=x=>["dream","dash","shield","heal","blink","boost","slow","barrier"].includes(x),weaponOk=x=>["orb","wave","spark","cannon","swift","frost","burst","arc","heavy","needle"].includes(x);
const weaponStats={orb:{delay:.72,damage:8,speed:395},wave:{delay:.85,damage:12,speed:290},spark:{delay:.38,damage:4,speed:400},cannon:{delay:1.45,damage:19,speed:290},swift:{delay:.75,damage:7,speed:540},frost:{delay:.95,damage:6,speed:350},burst:{delay:.62,damage:7,speed:380},arc:{delay:1.08,damage:11,speed:520},heavy:{delay:1.65,damage:21,speed:255},needle:{delay:.3,damage:3,speed:500}};
const maps={classic:[[377,158,46,144]],twin:[[275,85,42,130],[483,245,42,130]],maze:[[245,65,35,145],[520,250,35,145],[382,165,36,130]],open:[],cross:[[385,65,30,118],[385,277,30,118],[245,215,115,30],[440,215,115,30]]};
const mapWalls=()=>maps[room?.map]||maps.classic;
function blocked(x,y,r=16){return mapWalls().some(([bx,by,bw,bh])=>x+r>bx&&x-r<bx+bw&&y+r>by&&y-r<by+bh)}
function move(p,dx,dy){const x=clamp(p.x+dx,17,783),y=clamp(p.y+dy,17,443);if(!blocked(x,p.y))p.x=x;if(!blocked(p.x,y))p.y=y;}
function segmentHit(x1,y1,x2,y2,rect){const [rx,ry,rw,rh]=rect,dx=x2-x1,dy=y2-y1;let lo=0,hi=1;for(const [p,q] of [[-dx,x1-rx],[dx,rx+rw-x1],[-dy,y1-ry],[dy,ry+rh-y1]]){if(Math.abs(p)<1e-9){if(q<0)return null;}else{const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return null;}}return lo<=1&&hi>=0?Math.max(0,lo):null;}
function firstWallHit(x1,y1,x2,y2){let hit=null;for(const wall of mapWalls()){const t=segmentHit(x1,y1,x2,y2,wall);if(t!==null&&(hit===null||t<hit))hit=t;}return hit;}
function targetHit(x1,y1,x2,y2,target,radius){const dx=x2-x1,dy=y2-y1,fx=x1-target.x,fy=y1-target.y,a=dx*dx+dy*dy,c=fx*fx+fy*fy-radius*radius;if(c<=0)return 0;if(a<1e-9)return null;const b=2*(fx*dx+fy*dy),disc=b*b-4*a*c;if(disc<0)return null;const t=(-b-Math.sqrt(disc))/(2*a);return t>=0&&t<=1?t:null;}
const POINT_CAP=10,weaponPoints={orb:3,wave:3,spark:4,cannon:4,swift:3,frost:4,burst:3,arc:4,heavy:5,needle:4},skillPoints={dream:4,shield:4,dash:3,heal:4,blink:4,boost:4,slow:3,barrier:5};
function loadoutHP(b){if(!b||!weaponOk(b.weapon)||!skillOk(b.skill))return null;const remaining=POINT_CAP-weaponPoints[b.weapon]-skillPoints[b.skill]-Math.max(0,Math.floor(Number(b.speedPoints)||0));return remaining<0?null:100+remaining*15;}
const setConnecting=busy=>{window.fwPvpConnecting=busy;window.updateLoadout?.();};
const build=()=>({weapon:el("weapon").value,skill:el("skill").value,speedPoints:Number(el("speed-points").value||0)});
async function identity(){await auth.authStateReady();if(auth.currentUser)return auth.currentUser;return (await signInAnonymously(auth)).user;}
function cleanup(){clearInterval(loop);clearInterval(sendLoop);loop=sendLoop=null;stopRoom?.();stopInput?.();stopRoom=stopInput=null;window.fwPvpSetArenaMatchActive?.(false);window.fwPvpOnlineActive=false;code="";room=null;state=null;ended=false;lastRound=-1;el("online-exit").hidden=true;el("online-ready").hidden=true;el("online-code").textContent="—";el("arena-start").disabled=false;el("map").disabled=false;}
async function exit(){
 const old=code;
 cleanup();
 if(old&&me){
  try{await set(ref(db,ROOT+"/"+old+"/status"),"ended");}
  catch(error){status("방 종료를 저장하지 못했어요: "+error.message);return;}
 }
 status("온라인 방에서 나왔어요.");
}
window.fwPvpExitOnline=exit;el("online-exit").onclick=exit;
async function init(kind){
 if(window.fwPvpConnecting)return;
 const selectedBuild=build(),map=el("map").value;
 const candidate=el("join-code").value.trim().toUpperCase();
 if(loadoutHP(selectedBuild)===null){status("기본 무기와 특수 능력을 선택하고 10P 제한을 확인해 주세요.");return;}
 if(kind==="create"&&!Object.hasOwn(maps,map)){status("온라인 대전에서는 기본 맵을 선택해 주세요.");return;}
 if(kind==="join"&&!safeCode(candidate)){status("6자리 방 코드를 입력해 주세요.");return;}
 setConnecting(true);
 try{
  if(code)await exit();
  me=await identity();
  host=kind==="create";
  if(host){
   for(let i=0;i<8;i++){
    const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const roomCode=Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>chars[n%chars.length]).join("");
    const claimed=await runTransaction(ref(db,ROOT+"/"+roomCode),v=>v===null?{
     hostUid:me.uid,status:"waiting",readyHost:false,readyGuest:false,
     createdAt:Date.now(),updatedAt:Date.now(),hostBuild:selectedBuild,map
    }:undefined,{applyLocally:false});
    if(claimed.committed){code=roomCode;break;}
   }
   if(!code)throw Error("방 코드를 발급하지 못했어요.");
  }else{
   const target=ref(db,ROOT+"/"+candidate);
   const existing=(await get(target)).val();
   if(!existing)throw Error("방이 없어요. 방장에게 코드를 확인해 주세요.");
   if(existing.hostUid===me.uid)throw Error("다른 계정이나 별도의 게스트 세션으로 참가해 주세요.");
   if(existing.status!=="waiting")throw Error("이미 시작되었거나 종료된 방이에요.");
   if(existing.guest&&existing.guest.uid!==me.uid)throw Error("이미 다른 참가자가 있어요.");
   if(!existing.guest){
    if(Date.now()-existing.createdAt>600000)throw Error("방이 만료됐어요. 새 방을 만들어 주세요.");
    try{
     // The database only allows a guest to claim an empty slot.
     await set(ref(db,ROOT+"/"+candidate+"/guest"),{uid:me.uid,build:selectedBuild});
    }catch(error){
     const current=(await get(target)).val();
     if(current?.status!=="waiting")throw Error("방 상태가 변경됐어요. 방장에게 확인해 주세요.");
     if(current.guest?.uid!==me.uid){
      if(current.guest)throw Error("이미 다른 참가자가 있어요.");
      throw error;
     }
    }
   }
   code=candidate;
  }
  window.fwStopBossSpectating?.();
  window.fwPvpOnlineActive=true;
  window.fwPvpStopSolo?.();
  el("arena-start").disabled=true;
el("online-code").textContent=code;el("online-exit").hidden=false;el("online-ready").hidden=false;el("online-ready").disabled=false;el("online-ready").textContent="▶ 온라인 시작";status(host?"친구를 기다리는 중이에요. 방 코드 "+code+" 공유!":"방 참가 완료! 게임 동기화 중…");el("status").textContent="온라인 PVP";
const r=ref(db,ROOT+"/"+code);stopRoom=onValue(r,snap=>{const data=snap.val();if(!data){status("방이 삭제되었어요.");cleanup();return;}room=data;if(host)void startReadyRound(code,data);if(data.map&&maps[data.map])el("map").value=data.map;el("map").disabled=true;if(data.status==="ended"){status("상대가 나가 게임이 종료되었어요.");cleanup();return;}if(data.status==="ready"){status((host?"방장":"참가자")+"  준비 중 · 두 사람이 온라인 시작 버튼을 누르면 시작해요.");}if(data.status==="waiting"&&data.readyHost)status("준비 완료! 친구가 입장하고 온라인 시작 버튼을 누를 때까지 기다리는 중…");if(data.status==="rematch"){window.fwPvpSetArenaMatchActive?.(false);clearInterval(loop);clearInterval(sendLoop);loop=sendLoop=null;stopInput?.();stopInput=null;ended=false;lastRound=-1;el("online-ready").hidden=false;el("online-ready").disabled=host?!!data.readyHost:!!data.readyGuest;el("online-ready").textContent="↻ 재대결 준비";status("재대결 대기 중! 두 사람이 준비하면 다시 시작해요.");}
if(data.status==="playing"){el("online-ready").hidden=true;if(lastRound!==(data.round??0)){lastRound=data.round??0;fireBaseline=window.fwPvpControls?.fireSeq?.()||0;ended=false;window.fwPvpSetArenaMatchActive?.(data.state?.winner==null);clearInterval(loop);clearInterval(sendLoop);loop=sendLoop=null;stopInput?.();stopInput=null;}}
if(data.status==="playing"&&data.state?.winner!=null){el("online-ready").hidden=false;el("online-ready").disabled=false;el("online-ready").textContent="↻ 재대결 신청";}
if(data.status==="playing"&&host&&!loop&&!ended)hostStart();if(data.status==="playing"&&!host&&!sendLoop)guestStart();if(!host&&data.status==="playing"&&data.state){state=data.state;render(state);if(state.winner!==undefined&&state.winner!==null)status(state.winner===1?"🏆 승리!":"상대 승리!");}if(data.status==="waiting"){
 el("online-ready").disabled=host?data.readyHost:data.readyGuest;
 if(host&&!data.guest)status("친구를 기다리는 중 · 코드 "+code);
}if(data.status==="playing"&&data.state?.winner!=null)el("online-ready").disabled=host?data.readyHost:data.readyGuest;},e=>{status("DB 접근 오류: "+e.message+" · Firebase 규칙을 확인해 주세요.");cleanup();});
}catch(e){if(code)cleanup();status("연결 실패: "+e.message+(e.code?" [오류 코드: "+e.code+"]":""));}
finally{setConnecting(false);}}
el("online-create").onclick=()=>init("create");el("online-join").onclick=()=>init("join");
el("online-copy").onclick=async()=>{if(!code)return;try{await navigator.clipboard.writeText(code);status("코드를 복사했어요: "+code)}catch{status("방 코드: "+code)}};
let startPending=false,fireBaseline=0;
function canStartRound(data){
 return data?.status==="waiting"||(data?.status==="playing"&&data.state?.winner!=null);
}
async function startReadyRound(currentCode,data){
 if(startPending||!data.guest||!data.readyHost||!data.readyGuest||!canStartRound(data))return;
 startPending=true;
 try{
  await runTransaction(ref(db,ROOT+"/"+currentCode),v=>{
   if(v?.hostUid!==me.uid||!v.guest||!v.readyHost||!v.readyGuest||!canStartRound(v))return;
   return {...v,status:"playing",round:(v.round||0)+1,readyHost:false,readyGuest:false,state:null,guestInput:null,updatedAt:Date.now()};
  },{applyLocally:false});
 }catch(error){if(code===currentCode)status("대결 시작 실패: "+error.message);}
 finally{startPending=false;}
}
el("online-ready").onclick=async()=>{
 if(!code||!canStartRound(room))return;
 try{
  await set(ref(db,ROOT+"/"+code+"/"+(host?"readyHost":"readyGuest")),true);
  status("준비 완료! 상대 플레이어를 기다리는 중…");
 }catch(error){status("시작 준비 실패: "+error.message);}
};
function input(){
 const controls=window.fwPvpControls;
 const keys=controls?.keys;
 const move=controls?.movement?.()??{x:0,y:0};
 return {
  dx:move.x,dy:move.y,
  fireSeq:(controls?.fireSeq?.()||0)-fireBaseline,
  special:!!keys?.has("e")||!!controls?.specialPressed?.(),
  at:Date.now()
 };
}
function guestStart(){
 const roomPath=ROOT+"/"+code;
 const round=lastRound;
 sendLoop=setInterval(()=>{
  if(lastRound!==round||room?.status!=="playing"||room.state?.winner!=null)return;
  const packet=input();
  // The live database accepts only the eight digital directions and neutral.
  const threshold=Math.max(Math.abs(packet.dx),Math.abs(packet.dy))*(Math.SQRT2-1);
  packet.dx=Math.abs(packet.dx)>threshold?Math.sign(packet.dx):0;
  packet.dy=Math.abs(packet.dy)>threshold?Math.sign(packet.dy):0;
  set(ref(db,roomPath+"/guestInput"),packet).catch(e=>{
   if(lastRound===round&&room?.status==="playing")status("입력 전송 오류: "+e.message);
  });
 },100);
 status("온라인 대전 시작!");
}
function hostStart(){
 const makePlayer=(x,build)=>({
  x,y:230,hp:loadoutHP(build)||100,fireAt:-10,skillAt:-20,
  healUsed:false,stun:0,shield:0,slow:0,boost:0,lastFireSeq:0,vx:0,vy:0
 });
 const roomPath=ROOT+"/"+code;
 const round=lastRound;
 if(room.state?.winner!=null){
  ended=true;
  render(room.state);
  status(room.state.winner===0?"🏆 승리!":"상대 승리!");
  return;
 }
 state={players:[makePlayer(110,room.hostBuild),makePlayer(690,room.guest?.build)],bullets:[],winner:null};
 remoteInput={};
 lastOpponent=Date.now();
 stopInput=onValue(ref(db,roomPath+"/guestInput"),snap=>{
  remoteInput=snap.val()||{};
  if(snap.exists())lastOpponent=Date.now();
 });
 let startAt=performance.now(),last=startAt,seq=0,waiting=false;
 loop=setInterval(()=>{
  if(lastRound!==round||room?.status!=="playing"||ended)return;
  const now=performance.now(),t=(now-startAt)/1000,dt=clamp((now-last)/1000,0,.1);
  last=now;
  const idle=Date.now()-lastOpponent;
  if(idle>18000){waiting=true;status("상대의 연결이 끊겼어요. 복귀를 기다리는 중…");return;}
  if(waiting){waiting=false;status("온라인 대전 계속!");}
  // Missing packets must not keep a disconnected player's controls held down.
  const guestInput=idle>1000?{}:remoteInput;
  step(state,[input(),guestInput],t,dt,[room.hostBuild,room.guest?.build]);
  state.seq=++seq;
  state.sentAt=Date.now();
  render(state);
  if(state.winner!==null){
   ended=true;
   status(state.winner===0?"🏆 승리!":"상대 승리!");
  }
  set(ref(db,roomPath+"/state"),state).catch(e=>{
   if(lastRound===round&&room?.status==="playing")status("상태 전송 오류: "+e.message);
  });
 },100);
 status("온라인 대전 시작!");
}
function step(s,inputs,t,dt,builds){for(let i=0;i<2;i++){let p=s.players[i],v=inputs[i]||{},b=builds[i]||{weapon:"orb",skill:"dream"};if(!weaponOk(b.weapon)||!skillOk(b.skill))continue;const x=clamp(Number(v.dx)||0,-1,1),y=clamp(Number(v.dy)||0,-1,1),length=Math.max(1,Math.hypot(x,y)),d={x:x/length,y:y/length},target=s.players[1-i];if(t>=p.stun){const speed=220+Math.max(0,Math.min(10,Math.floor(Number(b.speedPoints)||0)))*25;p.vx+=(d.x*speed-(p.vx||0))*Math.min(1,dt*11);p.vy+=(d.y*speed-(p.vy||0))*Math.min(1,dt*11);move(p,p.vx*dt*(t<p.slow?.65:1),p.vy*dt*(t<p.slow?.65:1));}const wc=weaponStats[b.weapon];const seq=Number(v.fireSeq)||0;if(seq>p.lastFireSeq){p.lastFireSeq=seq;if(t-p.fireAt>=wc.delay){p.fireAt=t;const aim=norm(target.x-p.x,target.y-p.y);const damage=wc.damage*(t<p.boost?1.3:1);s.bullets.push({x:p.x,y:p.y,vx:aim.x*wc.speed,vy:aim.y*wc.speed,owner:i,dream:false,slow:b.weapon==="frost",life:2.5,weapon:b.weapon,damage});}}const cd={dream:10,shield:12,dash:6,heal:13,blink:9,boost:12,slow:9,barrier:13}[b.skill];if(v.special&&t-p.skillAt>=cd&&!(b.skill==="heal"&&p.healUsed)){p.skillAt=t;if(b.skill==="heal")p.healUsed=true;if(b.skill==="shield"||b.skill==="barrier")p.shield=t+(b.skill==="barrier"?2.8:2);else if(b.skill==="heal")p.hp=Math.min(loadoutHP(b)||100,p.hp+18);else if(b.skill==="boost")p.boost=t+3;else if(b.skill==="dash"||b.skill==="blink"){const dir=norm(target.x-p.x,target.y-p.y),scale=b.skill==="blink"?165:105;move(p,dir.x*scale,dir.y*scale);}else{const dir=norm(target.x-p.x,target.y-p.y);s.bullets.push({x:p.x,y:p.y,vx:dir.x*340,vy:dir.y*340,owner:i,dream:b.skill==="dream",slow:b.skill==="slow",life:2.5,weapon:b.skill,damage:b.skill==="slow"?3:0});}}}
for(let b of s.bullets){const ox=b.x,oy=b.y,target=s.players[1-b.owner],nx=ox+b.vx*dt,ny=oy+b.vy*dt;b.life-=dt;const wall=firstWallHit(ox,oy,nx,ny),hit=targetHit(ox,oy,nx,ny,target,b.dream?24:21);if(hit!==null&&(wall===null||hit<wall)){if(t>=target.shield){if(b.dream)target.stun=t+1.2;else {target.hp=Math.max(0,target.hp-(b.damage??12));if(b.slow)target.slow=t+1.5;}}b.life=0;}else if(wall!==null){b.life=0;}b.x=nx;b.y=ny;if(nx<0||nx>800||ny<0||ny>460)b.life=0;}
s.bullets=s.bullets.filter(b=>b.life>0).slice(-50);if(s.players.some(p=>p.hp<=0)){s.winner=s.players[0].hp<=0?1:0;}}
let skillDisplayStamp=null,skillDisplayUntil=0;function render(s){if(!window.fwPvpOnlineActive)return;if(s.winner!=null)window.fwPvpSetArenaMatchActive?.(false);const c=el("arena"),g=c.getContext("2d");g.fillStyle="#1d304b";g.fillRect(0,0,800,460);g.strokeStyle="#2b4364";for(let x=0;x<800;x+=40){g.beginPath();g.moveTo(x,0);g.lineTo(x,460);g.stroke()}for(let y=0;y<460;y+=40){g.beginPath();g.moveTo(0,y);g.lineTo(800,y);g.stroke()}for(const [x,y,w,h] of mapWalls()){g.fillStyle="#546889";g.fillRect(x,y,w,h);g.strokeStyle="#94a4c4";g.strokeRect(x,y,w,h);}(s.players||[]).forEach((p,i)=>{g.fillStyle=i===0?"#278bd5":"#df6e79";g.globalAlpha=.16;g.beginPath();g.arc(p.x-(p.vx||0)*.09,p.y-(p.vy||0)*.09,14,0,7);g.fill();g.globalAlpha=1;g.beginPath();g.arc(p.x,p.y,16,0,7);g.fill();g.strokeStyle="#e2eaff";g.stroke();g.fillStyle="#fff";g.font="12px sans-serif";g.textAlign="center";g.fillText(i===0?"P1":"P2",p.x,p.y+4);});for(const b of s.bullets||[]){const fx={orb:["#73d8ff",6],wave:["#b891ff",12],spark:["#ffe36d",4],cannon:["#ff875b",13],swift:["#bafbea",5],frost:["#83eaff",8],burst:["#ff8be4",8],arc:["#8ea5ff",7],heavy:["#efb16c",14],needle:["#fafafc",3],dream:["#c39aff",10],slow:["#9efad5",7]};const [color,r]=fx[b.weapon]||["#ff8f94",6];g.save();g.strokeStyle=color;g.globalAlpha=.3;g.lineWidth=r;g.beginPath();g.moveTo(b.x-b.vx*.05,b.y-b.vy*.05);g.lineTo(b.x,b.y);g.stroke();g.globalAlpha=1;g.shadowColor=color;g.shadowBlur=15;g.fillStyle=color;g.beginPath();g.arc(b.x,b.y,r,0,7);g.fill();g.restore();}const i=host?0:1,local=s.players?.[i],ability=(host?room?.hostBuild:room?.guest?.build)?.skill,cd={dream:10,shield:12,dash:6,heal:13,blink:9,boost:12,slow:9,barrier:13}[ability]||0,stamp=code+":"+room?.round+":"+local?.skillAt;if(stamp!==skillDisplayStamp){skillDisplayStamp=stamp;skillDisplayUntil=local?.skillAt>=0?performance.now()+cd*1000:0;}window.fwPvpPaintSkill?.(Math.max(0,(skillDisplayUntil-performance.now())/1000),ability==="heal"&&!!local?.healUsed);el("hp").textContent=Math.ceil(s.players?.[i]?.hp??100);el("aihp").textContent=Math.ceil(s.players?.[1-i]?.hp??100);el("online-opponent").textContent="상대";window.fwPvpUpdateArenaCamera?.(local?.x??c.width/2);}
window.addEventListener("pagehide",event=>{if(!event.persisted){clearInterval(loop);clearInterval(sendLoop);}});
