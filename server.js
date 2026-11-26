'use strict';
// Starts the PUBLIC site and the separate ADMIN app (different port, or a different domain on the same port).
const http=require('http'),L=require('./lib');
if(process.argv.includes('--totp-secret')){const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',b=L.crypto.randomBytes(20);let bits='',s='';for(const x of b)bits+=x.toString(2).padStart(8,'0');for(let i=0;i<bits.length;i+=5)s+=A[parseInt(bits.slice(i,i+5),2)];
  console.log('Admin 2FA secret (put in ADMIN_TOTP_SECRET):\n'+s+'\n\nAdd to your authenticator app:\notpauth://totp/Admin?secret='+s+'&issuer=ManagedPlatform');process.exit(0)}
const PASS=process.env.ADMIN_PASSWORD;
if(!PASS||PASS.length<12){console.error('Set ADMIN_PASSWORD (at least 12 characters).');process.exit(1)}
const pub=require('./public-app'),adm=require('./admin-app');
const PORT=+process.env.PORT||3000,APORT=+process.env.ADMIN_PORT||4000,AHOST=process.env.ADMIN_BIND||'127.0.0.1',ADOM=(process.env.ADMIN_DOMAIN||'').toLowerCase();
if(ADOM){http.createServer((q,r)=>((q.headers.host||'').split(':')[0].toLowerCase()===ADOM?adm:pub)(q,r)).listen(PORT,()=>console.log('Site and admin on port '+PORT+'. Admin is served only for host '+ADOM))}
else{http.createServer(pub).listen(PORT,()=>console.log('Public site:  http://localhost:'+PORT));
  http.createServer(adm).listen(APORT,AHOST,()=>console.log('Admin panel:  http://'+AHOST+':'+APORT+'  (separate app)'))}
// hourly jobs: expire unpaid crypto invoices, flag lapsed subscriptions
function jobs(){try{const I=L.load('invoices',[]);let ch=false;I.forEach(i=>{if(i.status==='awaiting_payment'&&Date.parse(i.expires)<Date.now()){i.status='expired';ch=true}});if(ch)L.save('invoices',I);
  const C=L.load('clients',[]);let lapsed=[];C.forEach(c=>{if(c.status==='active'&&c.paidUntil&&c.paidUntil<Date.now()){c.status='past_due';lapsed.push(c)}});
  if(lapsed.length){L.save('clients',C);lapsed.forEach(c=>L.mail(c.email,'Your plan payment is due','Hi '+c.name+', your plan period ended. Log in to pay and keep your account active.'));L.notifyAdmin('Lapsed subscriptions',lapsed.map(c=>c.email).join(', '))}}catch(e){console.error('job',e.message)}}
setInterval(jobs,36e5).unref();jobs();
console.log('Stripe: '+(L.SK?'on':'off')+'  Email: '+(process.env.RESEND_API_KEY?'on':'off')+'  Admin 2FA: '+(process.env.ADMIN_TOTP_SECRET?'on':'off'));
