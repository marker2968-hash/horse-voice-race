const $ = id => document.getElementById(id);
let socket, role, myId, audioCtx, analyser, stream, micLoop, running=false, startedAt=null, endsAt=null, players=[];
function show(id){["home","hostSetup","playerSetup","hostView","playerView"].forEach(x=>$(x).classList.toggle("hidden",x!==id));}
function connect(onopen){const proto=location.protocol==="https:"?"wss":"ws";socket=new WebSocket(`${proto}://${location.host}`);socket.onopen=onopen;socket.onmessage=e=>handle(JSON.parse(e.data));socket.onclose=()=>{if(role) setStatus("Соединение потеряно. Обнови страницу.");};}
function setStatus(t){$("playerStatus").textContent=t;}
$("hostBtn").onclick=()=>show("hostSetup");$("playerBtn").onclick=()=>show("playerSetup");
$("createHost").onclick=()=>{role="host";const code=$("hostCode").value.trim().toUpperCase()||"HORSE60";connect(()=>socket.send(JSON.stringify({type:"host",code})));show("hostView");$("roomLabel").textContent=code;$("roomCodeBig").textContent=code;};
$("joinBtn").onclick=()=>{role="player";const code=$("playerCode").value.trim().toUpperCase()||"HORSE60",name=$("playerName").value.trim()||"Участник";$("playerRoom").textContent=code;$("playerHello").textContent=name;show("playerView");connect(()=>socket.send(JSON.stringify({type:"join",code,name})));};
$("startBtn").onclick=()=>socket?.send(JSON.stringify({type:"start"}));$("resetBtn").onclick=()=>socket?.send(JSON.stringify({type:"reset"}));
function handle(m){
 if(m.type==="error"){alert(m.message);return;}
 if(m.type==="joined"){myId=m.id;setStatus(`Ты в игре! Участников: ${m.players}. Ожидаем старт.`);}
 if(m.type==="hosted"){
  $("roomLabel").textContent=m.code;
  const joinUrl=`${location.origin}/?join=${encodeURIComponent(m.code)}`;
  $("qr").innerHTML="";
  if(window.QRCode) new QRCode($("qr"),{text:joinUrl,width:132,height:132,colorDark:"#101426",colorLight:"#ffffff"});
}
 if(m.type==="start"){startedAt=m.startedAt;endsAt=m.endsAt;if(role==="player")setStatus("ПОЕХАЛИ! Кричи в микрофон!");}
 if(m.type==="state"){players=m.players||[];startedAt=m.startedAt;endsAt=m.endsAt;if(role==="host")renderHost();if(role==="player"){const me=players.find(p=>p.id===myId);if(me){$("myProgress").textContent=Math.floor(me.progress)+"%";$("myFill").style.width=me.progress+"%";}}}
 if(m.type==="finished"){players=m.results||[];if(role==="host"){renderHost();const top=players.slice(0,3);$("winner").classList.remove("hidden");$("winner").innerHTML="🏆 РЕЗУЛЬТАТЫ ГОНКИ<br>"+(top.length?top.map((p,i)=>["🥇","🥈","🥉"][i]+" "+escapeHtml(p.name)).join("　"): "Участники не подключились");}if(role==="player")setStatus("ФИНИШ! Спасибо за участие!");}
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function renderHost(){
 $("count").textContent=players.length;
 const now=Date.now();let left=endsAt?Math.max(0,Math.ceil((endsAt-now)/1000)):60;
 $("timer").textContent=`${String(Math.floor(left/60)).padStart(2,"0")}:${String(left%60).padStart(2,"0")}`;
 $("raceStatus").textContent=startedAt?"ГОНКА ИДЁТ":"Ожидание старта";
 const sorted=[...players].sort((a,b)=>b.progress-a.progress);
 $("lanes").innerHTML=sorted.map((p,i)=>`<div class="lane"><div class="rank">${i+1}</div><div class="laneName">${escapeHtml(p.name)}</div><div class="track"><div class="fill" style="width:${p.progress}%"></div></div><div class="percent">${Math.floor(p.progress)}%</div></div>`).join("");
}
setInterval(()=>{if(role==="host")renderHost();},250);
$("micBtn").onclick=async()=>{
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  audioCtx=new (window.AudioContext||window.webkitAudioContext)();const source=audioCtx.createMediaStreamSource(stream);analyser=audioCtx.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
  running=true;$("micBtn").textContent="🎤 МИКРОФОН ВКЛЮЧЁН";$("micBtn").disabled=true;setStatus("Микрофон готов. Ждём старт ведущего…");
  const data=new Uint8Array(analyser.fftSize);
  micLoop=setInterval(()=>{if(!running)return;analyser.getByteTimeDomainData(data);let sum=0;for(let i=0;i<data.length;i++){let v=(data[i]-128)/128;sum+=v*v;}let rms=Math.sqrt(sum/data.length);let level=Math.min(1,rms*3.2);$("meterFill").style.width=Math.min(100,level*250)+"%";$("meterText").textContent=level>.08?"Громкость обнаружена!":"Говори или кричи громче";if(socket?.readyState===1)socket.send(JSON.stringify({type:"voice",level}));},100);
 }catch(e){setStatus("Не удалось включить микрофон. Разреши доступ и открой сайт по HTTPS.");}
};
window.addEventListener("beforeunload",()=>{running=false;if(micLoop)clearInterval(micLoop);if(stream)stream.getTracks().forEach(t=>t.stop());});

const joinParam=new URLSearchParams(location.search).get("join");
if(joinParam){$("playerCode").value=joinParam.toUpperCase();show("playerSetup");}
