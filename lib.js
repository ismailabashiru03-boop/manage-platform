'use strict';
// Shared core: storage, sessions, TOTP, encryption for KYC files, email, Stripe, helpers.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const DATA=process.env.DATA_DIR||path.join(__dirname,'data');
fs.mkdirSync(path.join(DATA,'kyc'),{recursive:true,mode:0o700});
const rd=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const DEFAULTS=JSON.parse(rd('defaults.json')),SETTINGS0=JSON.parse(rd('settings.defaults.json'));
const F=n=>path.join(DATA,n+'.json');
const load=(k,d)=>{try{return JSON.parse(fs.readFileSync(F(k),'utf8'))}catch(e){return d}};
const save=(k,v)=>{const t=F(k)+'.tmp';fs.writeFileSync(t,JSON.stringify(v,null,2),{mode:0o600});fs.renameSync(t,F(k))};
const settings=()=>load('settings',null)||SETTINGS0;
function keyOf(file,env){if(process.env[env])return crypto.createHash('sha256').update(process.env[env]).digest();const f=path.join(DATA,file);try{return Buffer.from(fs.readFileSync(f,'utf8'),'hex')}catch(e){const k=crypto.randomBytes(32);fs.writeFileSync(f,k.toString('hex'),{mode:0o600});return k}}
const SECRET=keyOf('secret.key','SESSION_SECRET'),KYCKEY=keyOf('kyc.key','KYC_KEY');
// ---- sessions (signed cookies)
function sessions(name,tag,lax,ttl){const key=crypto.createHmac('sha256',SECRET).update(tag).digest(),sg=(id,e)=>crypto.createHmac('sha256',key).update(id+'.'+e).digest('hex'),ss='; HttpOnly; SameSite='+(lax?'Lax':'Strict')+'; Path=/';
 return{issue(req,id){const e=Date.now()+ttl;return name+'='+id+'.'+e+'.'+sg(id,e)+ss+'; Max-Age='+Math.floor(ttl/1000)+(req.headers['x-forwarded-proto']==='https'?'; Secure':'')},clear:name+'='+ss+'; Max-Age=0',
  who(req){const m=new RegExp('(?:^|;\\s*)'+name+'=([\\w-]+)\\.(\\d+)\\.([a-f0-9]{64})').exec(req.headers.cookie||'');if(!m||+m[2]<Date.now())return null;const a=Buffer.from(m[3]),b=Buffer.from(sg(m[1],m[2]));return a.length===b.length&&crypto.timingSafeEqual(a,b)?m[1]:null}}}
const h256=s=>crypto.createHash('sha256').update(String(s)).digest();
const same=(a,b)=>crypto.timingSafeEqual(h256(a),h256(b));
// ---- passwords
const scryptP=(p,s)=>new Promise((ok,no)=>crypto.scrypt(p,s,64,(e,k)=>e?no(e):ok(k)));
async function hashPw(p){const s=crypto.randomBytes(16);return s.toString('hex')+':'+(await scryptP(p,s)).toString('hex')}
async function checkPw(p,h){const[s,k]=h.split(':'),d=await scryptP(p,Buffer.from(s,'hex')),a=Buffer.from(k,'hex');return a.length===d.length&&crypto.timingSafeEqual(a,d)}
// ---- TOTP (RFC 6238) for admin 2FA
function b32(s){const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of s.replace(/[=\s]/g,'').toUpperCase()){const v=A.indexOf(c);if(v<0)throw new Error('bad base32');bits+=v.toString(2).padStart(5,'0')}const o=[];for(let i=0;i+8<=bits.length;i+=8)o.push(parseInt(bits.slice(i,i+8),2));return Buffer.from(o)}
function totp(secret,t,digits){t=t==null?Date.now():t;digits=digits||6;const c=Buffer.alloc(8);c.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=crypto.createHmac('sha1',b32(secret)).update(c).digest(),o=h[19]&15;return String((((h[o]&0x7f)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%(10**digits)).padStart(digits,'0')}
const totpOk=(secret,code)=>/^\d{6}$/.test(String(code||''))&&[-1,0,1].some(d=>same(totp(secret,Date.now()+d*30000),String(code)));
// ---- KYC file encryption (AES-256-GCM)
function enc(buf){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KYCKEY,iv),ct=Buffer.concat([c.update(buf),c.final()]);return Buffer.concat([iv,c.getAuthTag(),ct])}
function dec(b){const d=crypto.createDecipheriv('aes-256-gcm',KYCKEY,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()])}
// ---- http helpers
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function mkSend(csp){const send=(res,code,body,type,extra)=>{res.writeHead(code,Object.assign({'Content-Type':type||'application/json','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':csp,'Cache-Control':'no-store'},extra||{}));res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body))};
 return{send,json:(res,code,o,extra)=>send(res,code,o,'application/json',extra)}}
function body(req,max){max=max||200000;return new Promise((ok,no)=>{let b='',n=0;req.on('data',c=>{n+=c.length;if(n>max){no(new Error('too large'));req.destroy()}else b+=c});req.on('end',()=>{try{ok(b?JSON.parse(b):{})}catch(e){no(new Error('bad json'))}});req.on('error',no)})}
const raw=req=>new Promise((ok,no)=>{const b=[];let n=0;req.on('data',c=>{n+=c.length;if(n>500000){no(new Error('too large'));req.destroy()}else b.push(c)});req.on('end',()=>ok(Buffer.concat(b).toString('utf8')));req.on('error',no)});
function clean(v){if(typeof v==='string')return v.replace(/[<>]/g,'').slice(0,2000);if(Array.isArray(v))return v.map(clean);if(v&&typeof v==='object'){const o={};for(const k of Object.keys(v))o[k.replace(/[^\w]/g,'')]=clean(v[k]);return o}return v}
const num=(x,lo,hi)=>typeof x==='number'&&isFinite(x)&&x>=lo&&x<=hi;
const hits=new Map();
function limited(key,max,ms){const n=Date.now(),h=(hits.get(key)||[]).filter(t=>n-t<ms);h.push(n);hits.set(key,h);if(hits.size>5000)for(const[k,v]of hits)if(!v.length||n-v[v.length-1]>ms)hits.delete(k);return h.length>max}
const ip=req=>((req.headers['x-forwarded-for']||'').split(',')[0].trim())||req.socket.remoteAddress;
const iso=()=>new Date().toISOString(),uid=()=>crypto.randomUUID();
// ---- email (Resend) and Stripe
async function mail(to,subject,text){const k=process.env.RESEND_API_KEY;if(!k||!to)return;try{const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+k,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.MAIL_FROM||'onboarding@resend.dev',to:[to],subject,text}),signal:AbortSignal.timeout(15000)});if(!r.ok)console.error('mail failed',r.status)}catch(e){console.error('mail error',e.message)}}
const notifyAdmin=(s,t)=>mail(process.env.ADMIN_EMAIL,s,t);
const SK=process.env.STRIPE_SECRET_KEY;
async function stripe(method,p,params,key){const h={Authorization:'Bearer '+SK,'Content-Type':'application/x-www-form-urlencoded'};if(key)h['Idempotency-Key']=key;const r=await fetch('https://api.stripe.com/v1'+p,{method,headers:h,body:params?new URLSearchParams(params).toString():undefined,signal:AbortSignal.timeout(20000)});const j=await r.json();if(!r.ok)throw new Error((j.error&&j.error.message)||'Stripe error');return j}
// ---- ledger + audit
function ledger(e){const T=load('transactions',[]);T.unshift(Object.assign({id:uid(),date:iso(),status:'completed',note:''},e));save('transactions',T)}
function audit(who,action,detail){try{fs.appendFileSync(path.join(DATA,'audit.log'),JSON.stringify({t:iso(),who,action,detail})+'\n',{mode:0o600})}catch(e){}}
const kycOf=c=>c.kyc||(c.kyc={status:'none',files:{}});
const pub=c=>{const o=Object.assign({},c);delete o.hash;return o};
module.exports={DATA,rd,DEFAULTS,SETTINGS0,load,save,settings,sessions,same,hashPw,checkPw,totp,totpOk,enc,dec,esc,mkSend,body,raw,clean,num,limited,ip,iso,uid,mail,notifyAdmin,SK,stripe,ledger,audit,kycOf,pub,crypto,fs,path};
