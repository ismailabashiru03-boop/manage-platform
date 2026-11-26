'use strict';
// PUBLIC app: marketing site, client accounts, KYC upload, card + crypto payments. Contains no admin routes.
const L=require('./lib'),{load,save,body,raw,clean,num,limited,ip,iso,uid,mail,notifyAdmin,SK,stripe,ledger,kycOf,pub,crypto,fs,path,esc}=L;
const WH=process.env.STRIPE_WEBHOOK_SECRET,BASE=(process.env.BASE_URL||'').replace(/\/$/,'');
const CSP="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const {send,json}=L.mkSend(CSP),S=L.sessions('kc','client',true,14*864e5);
const TEMPLATE=L.rd('public/index.html'),CLIENTPAGE=L.rd('public/client.html');
const base=req=>BASE||((req.headers['x-forwarded-proto']||'http')+'://'+req.headers.host);
const EM=/^[^\s@]+@[^\s@]+\.[^\s@]+$/,upd=fn=>{const C=load('clients',[]),r=fn(C);save('clients',C);return r};
const avail=c=>Math.round(c.payouts.filter(x=>x.status==='available').reduce((a,x)=>a+x.share,0)*100)/100;
const coins=()=>L.settings().coins.filter(c=>c.enabled&&c.address&&c.rate>0);
function page(){const c=load('content',L.DEFAULTS),cl=Math.round(+c.split.client)||80,w=String(c.brand).split(' '),logo=w.length>1?esc(w[0])+'<span>'+esc(w.slice(1).join(' '))+'</span>':esc(c.brand);
  return TEMPLATE.replace(/\{\{CLIENT\}\}/g,()=>cl).replace(/\{\{DESK\}\}/g,()=>100-cl).replace(/\{\{LOGO\}\}/g,()=>logo).replace(/\{\{BRAND\}\}/g,()=>esc(c.brand))
   .replace('{{HEADLINE}}',()=>esc(c.headline)).replace('{{LEAD}}',()=>esc(c.lead))
   .replace(/<!--FAQ-->[\s\S]*<!--\/FAQ-->/,()=>c.faq.map(f=>'<details><summary>'+esc(f.q)+'</summary><p>'+esc(f.a)+'</p></details>').join('\n    '))
   .replace('<!--CONTENT-->',()=>'<script>window.__C='+JSON.stringify(c).replace(/</g,'\\u003c')+'</script>')}
const checkout=(c,b)=>stripe('POST','/checkout/sessions',{mode:'subscription',success_url:b+'/account?paid=1',cancel_url:b+'/account?cancelled=1',customer_email:c.email,client_reference_id:c.id,'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(Math.round(c.plan.price*100)),'line_items[0][price_data][recurring][interval]':'month','line_items[0][price_data][product_data][name]':load('content',L.DEFAULTS).brand+' '+c.plan.label+' managed account'});
function verifyStripe(rb,h){if(!WH||!h)return false;const parts=h.split(','),t=(parts.find(x=>x.startsWith('t='))||'').slice(2);if(!t||Math.abs(Date.now()/1000-+t)>300)return false;const exp=crypto.createHmac('sha256',WH).update(t+'.'+rb).digest('hex');return parts.filter(x=>x.startsWith('v1=')).some(x=>{const v=x.slice(3);return v.length===exp.length&&crypto.timingSafeEqual(Buffer.from(v),Buffer.from(exp))})}
function onStripe(ev){const o=ev.data.object;
  if(ev.type==='checkout.session.completed'){const c=upd(C=>{const x=C.find(c=>c.id===o.client_reference_id);if(x&&x.status!=='refunded'){x.status='active';x.paidUntil=Date.now()+35*864e5;x.stripe={customer:o.customer,subscription:o.subscription}}return x});
    if(c){ledger({type:'payment_card',direction:'in',clientId:c.id,name:c.name,email:c.email,usd:c.plan.price,coin:'USD',note:'Stripe checkout '+c.plan.label});mail(c.email,'Your account is active','Hi '+c.name+', your '+c.plan.label+' plan is active. Log in to follow your account.');notifyAdmin('New subscriber (card)',c.name+' ('+c.email+') '+c.plan.label)}}
  else if(ev.type==='invoice.payment_failed')upd(C=>{const x=C.find(c=>c.stripe&&c.stripe.customer===o.customer);if(x&&x.status==='active')x.status='past_due'});
  else if(ev.type==='invoice.paid')upd(C=>{const x=C.find(c=>c.stripe&&c.stripe.customer===o.customer);if(x&&x.status!=='refunded'){if(x.status==='past_due')x.status='active';x.paidUntil=Date.now()+35*864e5;if(o.billing_reason==='subscription_cycle')ledger({type:'payment_card',direction:'in',clientId:x.id,name:x.name,email:x.email,usd:(o.amount_paid||0)/100,coin:'USD',note:'Stripe renewal'})}})
  else if(ev.type==='customer.subscription.deleted')upd(C=>{const x=C.find(c=>c.stripe&&c.stripe.subscription===o.id);if(x&&x.status!=='refunded')x.status='cancelled'})}
const IMG={jpeg:b=>b[0]===0xFF&&b[1]===0xD8&&b[2]===0xFF,png:b=>b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))};
const age=d=>{const t=new Date(d),n=new Date();let a=n.getFullYear()-t.getFullYear();if(n<new Date(n.getFullYear(),t.getMonth(),t.getDate()))a--;return a};
async function handle(req,res){try{
  const p=new URL(req.url,'http://x').pathname,m=req.method;
  if(m==='GET'&&p==='/')return send(res,200,page(),'text/html; charset=utf-8');
  if(m==='GET'&&p==='/account')return send(res,200,CLIENTPAGE,'text/html; charset=utf-8');
  if(m==='GET'&&p==='/healthz')return json(res,200,{ok:true});
  if(m==='GET'&&p==='/api/content')return json(res,200,load('content',L.DEFAULTS));
  if(m==='POST'&&p==='/api/stripe/webhook'){const rb=await raw(req);if(!verifyStripe(rb,req.headers['stripe-signature']))return json(res,400,{error:'bad signature'});onStripe(JSON.parse(rb));return json(res,200,{received:true})}
  if(m==='POST'&&p==='/api/signup'){
    if(limited('su:'+ip(req),6,3600e3))return json(res,429,{error:'Too many attempts. Please try later.'});
    const r0=await body(req),b=clean(r0),pl=load('content',L.DEFAULTS).plans.find(x=>x.label===b.plan),em=String(b.email||'').trim().toLowerCase(),pw=r0.password;
    if(!pl||!b.name||!EM.test(em)||typeof pw!=='string'||pw.length<8||pw.length>200)return json(res,400,{error:'Enter your name, a valid email and a password of at least 8 characters.'});
    if(load('clients',[]).some(c=>c.email===em))return json(res,409,{error:'An account with this email already exists. Please log in.'});
    const c={id:uid(),created:iso(),name:b.name,email:em,hash:await L.hashPw(pw),plan:{label:pl.label,size:pl.size,price:pl.price},status:'pending',trader:'',balance:0,payouts:[],stripe:null,paidUntil:null,wallet:null,kyc:{status:'none',files:{}}};
    upd(C=>{C.push(c)});notifyAdmin('New sign-up',c.name+' ('+em+') chose '+pl.label);return json(res,200,{ok:true},{'Set-Cookie':S.issue(req,c.id)})}
  if(m==='POST'&&p==='/api/client/login'){const b=await body(req),em=String(b.email||'').trim().toLowerCase();
    if(limited('cl:'+ip(req),10,900e3)||limited('cl:'+em,10,900e3))return json(res,429,{error:'Too many attempts. Try again in 15 minutes.'});
    const c=load('clients',[]).find(x=>x.email===em);
    if(!c||typeof b.password!=='string'||!(await L.checkPw(b.password,c.hash)))return json(res,401,{error:'Wrong email or password'});
    return json(res,200,{ok:true},{'Set-Cookie':S.issue(req,c.id)})}
  if(m==='POST'&&p==='/api/client/logout')return json(res,200,{ok:true},{'Set-Cookie':S.clear});
  if(p.startsWith('/api/client/')){
    const id=S.who(req),c=id&&load('clients',[]).find(x=>x.id===id);if(!c)return json(res,401,{error:'Not logged in'});
    const con=load('content',L.DEFAULTS),k=kycOf(c);
    if(m==='GET'&&p==='/api/client/me'){const cc=L.pub(c);cc.kyc={status:k.status,note:k.note||'',files:Object.keys(k.files||{})};
      return json(res,200,{client:cc,traders:con.traders.map(t=>t.name),brand:con.brand,split:con.split.client,billing:!!SK,available:avail(c),coins:coins().map(x=>({id:x.id,name:x.name,network:x.network})),allCoins:L.settings().coins.map(x=>({id:x.id,name:x.name,network:x.network})),
        invoices:load('invoices',[]).filter(i=>i.clientId===c.id),withdrawals:load('withdrawals',[]).filter(w=>w.clientId===c.id),refunds:load('refunds',[]).filter(r=>r.clientId===c.id)})}
    if(m!=='POST')return json(res,404,{error:'Not found'});
    if(p==='/api/client/kyc/upload'){const b=await body(req,6e6);
      if(k.status==='pending'||k.status==='approved')return json(res,400,{error:'Verification is already '+k.status+'.'});
      if(limited('ku:'+c.id,30,3600e3))return json(res,429,{error:'Too many uploads. Try later.'});
      const mt=/^data:image\/(jpeg|png);base64,([A-Za-z0-9+\/=]+)$/.exec(b.data||'');if(!['id_front','id_back','selfie'].includes(b.kind)||!mt)return json(res,400,{error:'Upload a JPEG or PNG photo.'});
      const buf=Buffer.from(mt[2],'base64');if(buf.length<2000||buf.length>4e6)return json(res,400,{error:'Photo is too small or too large (max 4 MB).'});if(!IMG[mt[1]](buf))return json(res,400,{error:'File is not a valid image.'});
      const dir=path.join(L.DATA,'kyc',c.id);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(dir,b.kind+'.bin'),L.enc(buf),{mode:0o600});
      upd(C=>{const x=C.find(y=>y.id===c.id),kk=kycOf(x);kk.files[b.kind]={type:mt[1],size:buf.length,at:iso()}});return json(res,200,{ok:true})}
    if(p==='/api/client/kyc/submit'){const b=clean(await body(req));
      if(k.status==='pending'||k.status==='approved')return json(res,400,{error:'Verification is already '+k.status+'.'});
      if(!k.files.id_front||!k.files.selfie)return json(res,400,{error:'Upload the front of your ID and a selfie first.'});
      const nm=String(b.fullName||'').trim(),co=String(b.country||'').trim();
      if(nm.length<2||nm.length>120||co.length<2||co.length>60||!['Passport','National ID','Driver licence'].includes(b.docType)||!/^\d{4}-\d{2}-\d{2}$/.test(b.dob||'')||age(b.dob)<18||age(b.dob)>110||b.consent!==true)return json(res,400,{error:'Complete all fields, be 18 or older, and tick the consent box.'});
      upd(C=>{const x=C.find(y=>y.id===c.id),kk=kycOf(x);kk.status='pending';kk.details={fullName:nm,dob:b.dob,country:co,docType:b.docType};kk.submittedAt=iso();kk.consentAt=iso();kk.note=''});
      notifyAdmin('KYC submitted',c.name+' ('+c.email+') submitted verification documents.');return json(res,200,{ok:true})}
    const b=clean(await body(req));
    if(p==='/api/client/trader'){if(!con.traders.some(t=>t.name===b.name))return json(res,400,{error:'Unknown trader'});upd(C=>{C.find(x=>x.id===c.id).trader=b.name});return json(res,200,{ok:true})}
    if(p==='/api/client/wallet'){const co=L.settings().coins.find(x=>x.id===b.coinId),ad=String(b.address||'').trim();if(!co||!/^[A-Za-z0-9]{10,100}$/.test(ad))return json(res,400,{error:'Choose a coin and enter a valid wallet address.'});upd(C=>{C.find(x=>x.id===c.id).wallet={coinId:co.id,coin:co.name,network:co.network,address:ad}});return json(res,200,{ok:true})}
    if(p==='/api/client/withdraw'){if(c.status!=='active')return json(res,400,{error:'Your account must be active to withdraw.'});if(k.status!=='approved')return json(res,400,{error:'Complete identity verification before withdrawing.'});if(!c.wallet)return json(res,400,{error:'Save your payout wallet first.'});
      const a=avail(c);if(a<=0)return json(res,400,{error:'Nothing is available to withdraw yet.'});const w={id:uid(),clientId:c.id,name:c.name,email:c.email,amount:a,wallet:c.wallet,created:iso(),status:'pending'};
      upd(C=>{C.find(x=>x.id===c.id).payouts.forEach(x=>{if(x.status==='available'){x.status='requested';x.wid=w.id}})});const W=load('withdrawals',[]);W.unshift(w);save('withdrawals',W);notifyAdmin('Withdrawal request',c.name+' requested $'+a.toFixed(2));return json(res,200,{ok:true})}
    if(p==='/api/client/refund'){const R=load('refunds',[]);if(c.status==='refunded')return json(res,400,{error:'This account has already been refunded.'});if(R.some(r=>r.clientId===c.id&&r.status==='pending'))return json(res,400,{error:'You already have a refund request in review.'});
      R.unshift({id:uid(),clientId:c.id,name:c.name,email:c.email,plan:c.plan.label,reason:String(b.reason||'').slice(0,1000),status:'pending',created:iso(),note:''});save('refunds',R);notifyAdmin('Refund request',c.name+': '+String(b.reason||'').slice(0,300));mail(c.email,'We received your refund request','Hi '+c.name+', your refund request is in review. We will email you with the outcome.');return json(res,200,{ok:true})}
    if(p==='/api/client/crypto/invoice'){if(c.status==='refunded')return json(res,400,{error:'This account has been refunded.'});const co=coins().find(x=>x.id===b.coinId);if(!co)return json(res,400,{error:'That coin is not available.'});
      if(limited('inv:'+c.id,10,3600e3))return json(res,429,{error:'Too many invoices. Try later.'});
      const f=10**(co.decimals||2),amt=Math.ceil(c.plan.price/co.rate*f)/f,I=load('invoices',[]);I.forEach(i=>{if(i.clientId===c.id&&i.status==='awaiting_payment')i.status='expired'});
      const inv={id:uid(),ref:crypto.randomBytes(3).toString('hex').toUpperCase(),clientId:c.id,name:c.name,email:c.email,plan:c.plan.label,usd:c.plan.price,coinId:co.id,coin:co.name,network:co.network,address:co.address,explorer:co.explorer,amount:amt,status:'awaiting_payment',txid:'',created:iso(),expires:new Date(Date.now()+(L.settings().invoiceHours||24)*36e5).toISOString(),note:''};
      I.unshift(inv);save('invoices',I);return json(res,200,{ok:true,invoice:inv})}
    if(p==='/api/client/crypto/txid'){const I=load('invoices',[]),inv=I.find(i=>i.id===b.invoiceId&&i.clientId===c.id),tx=String(b.txid||'').trim();
      if(!inv||!['awaiting_payment','expired'].includes(inv.status))return json(res,400,{error:'This invoice cannot accept a transaction ID.'});
      if(!/^(0x)?[A-Za-z0-9]{16,128}$/.test(tx))return json(res,400,{error:'Enter a valid transaction ID (hash).'});
      if(I.some(i=>i.txid&&i.txid.toLowerCase()===tx.toLowerCase()))return json(res,409,{error:'That transaction ID has already been submitted.'});
      inv.txid=tx;inv.status='awaiting_confirmation';inv.submitted=iso();save('invoices',I);notifyAdmin('Crypto payment to verify',c.name+' submitted '+inv.amount+' '+inv.coin+' ('+inv.network+'), ref '+inv.ref);return json(res,200,{ok:true})}
    if(p==='/api/client/billing'){if(!SK||!c.stripe)return json(res,400,{error:'Card billing is not available for this account.'});try{return json(res,200,{url:(await stripe('POST','/billing_portal/sessions',{customer:c.stripe.customer,return_url:base(req)+'/account'})).url})}catch(e){return json(res,502,{error:e.message})}}
    if(p==='/api/client/checkout'){if(!SK||c.status==='refunded')return json(res,400,{error:'Card payment is not available.'});try{return json(res,200,{url:(await checkout(c,base(req))).url})}catch(e){return json(res,502,{error:e.message})}}
    return json(res,404,{error:'Not found'})}
  json(res,404,{error:'Not found'})
}catch(e){json(res,e.message==='too large'?413:400,{error:e.message==='too large'?'Request too large':'Bad request'})}}
module.exports=handle;
