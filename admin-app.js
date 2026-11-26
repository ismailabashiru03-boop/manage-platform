'use strict';
// ADMIN app: separate from the public site (own port or domain, own login + optional 2FA, own cookie).
const L=require('./lib'),{load,save,body,clean,num,limited,ip,iso,uid,mail,SK,stripe,ledger,audit,kycOf,pub,fs,path}=L;
const CSP="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const {send,json}=L.mkSend(CSP),S=L.sessions('ka','admin',false,8*36e5);
const PASS=process.env.ADMIN_PASSWORD,TOTP=process.env.ADMIN_TOTP_SECRET,ALLOW=(process.env.ADMIN_IPS||'').split(',').map(s=>s.trim()).filter(Boolean);
const PAGE=L.rd('admin/admin.html'),KINDS=['id_front','id_back','selfie'],UUID=/^[\w-]{36}$/;
function validContent(c){
  if(!c||typeof c.brand!=='string'||!c.brand.trim())return 'Brand name is required';
  if(typeof c.headline!=='string'||typeof c.lead!=='string')return 'Headline and intro text are required';
  if(!c.split||!num(c.split.client,1,99))return 'Profit split must be between 1 and 99';
  if(!Array.isArray(c.plans)||c.plans.length<1||c.plans.length>8||!c.plans.every(p=>p.label&&num(p.size,1,1e9)&&num(p.price,0,1e7)))return 'Plans need a label, size and price (1 to 8 plans)';
  if(!Array.isArray(c.traders)||c.traders.length>24||!c.traders.every(t=>t.name&&num(t.years,0,80)&&(t.weeks||[]).every(w=>/^\d{4}-\d{2}-\d{2}$/.test(w.week)&&num(w.pct,-100,10000))))return 'Each trader needs a name, years, and valid weekly dates and growth numbers';
  if(!Array.isArray(c.risk)||c.risk.length<1||c.risk.length>4||!c.risk.every(r=>r.name&&num(r.daily,0,100)&&num(r.total,0,100)&&num(r.trade,0,100)&&num(r.meter,1,3)))return 'Risk levels need a name, percentages and a meter from 1 to 3 (1 to 4 levels)';
  if(!Array.isArray(c.faq)||c.faq.length>30||!c.faq.every(f=>f.q&&f.a))return 'Each FAQ needs a question and answer';return null}
function validSettings(s){if(!s||!num(s.invoiceHours,1,168)||!Array.isArray(s.coins)||s.coins.length>12)return 'Invalid settings';
  for(const c of s.coins){if(!/^[a-z0-9-]{2,30}$/.test(c.id||'')||!c.name||!c.network||(c.address&&!/^[A-Za-z0-9]{10,100}$/.test(c.address))||!num(c.rate,0,1e9)||!num(c.decimals,0,8)||!/^https:\/\//.test(c.explorer||'')||typeof c.enabled!=='boolean')return 'Each coin needs an id, name, network, a valid address (letters and numbers only), rate, decimals and an https explorer link';
    if(c.enabled&&(!c.address||c.rate<=0))return c.name+' ('+c.network+') is enabled but has no address or rate'}
  if(new Set(s.coins.map(c=>c.id)).size!==s.coins.length)return 'Coin ids must be unique';return null}
const csvCell=v=>{v=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
const upd=fn=>{const C=load('clients',[]),r=fn(C);save('clients',C);return r};
async function handle(req,res){try{
  const p=new URL(req.url,'http://x').pathname,m=req.method;
  if(ALLOW.length&&!ALLOW.includes(ip(req)))return json(res,404,{error:'Not found'});
  if(m==='GET'&&p==='/')return send(res,200,PAGE,'text/html; charset=utf-8',{'X-Robots-Tag':'noindex'});
  if(m==='POST'&&p==='/login'){
    if(limited('al:'+ip(req),6,15*60e3))return json(res,429,{error:'Too many attempts. Try again in 15 minutes.'});
    const b=await body(req);if(typeof b.password!=='string'||!L.same(b.password,PASS)||(TOTP&&!L.totpOk(TOTP,b.code)))return json(res,401,{error:TOTP?'Wrong password or code':'Wrong password'});
    audit('admin','login',ip(req));return json(res,200,{ok:true,totp:!!TOTP},{'Set-Cookie':S.issue(req,'admin')})}
  if(m==='POST'&&p==='/logout')return json(res,200,{ok:true},{'Set-Cookie':S.clear});
  if(!p.startsWith('/api/'))return json(res,404,{error:'Not found'});
  if(S.who(req)!=='admin')return json(res,401,{error:'Not logged in'});
  if(m!=='GET'&&!/json/.test(req.headers['content-type']||''))return json(res,415,{error:'JSON only'});
  if(m==='GET'&&p==='/api/me')return json(res,200,{ok:true,stripe:!!SK,totp:!!TOTP});
  if(m==='GET'&&p==='/api/summary'){const T=load('transactions',[]),since=Date.now()-30*864e5,sum=d=>Math.round(T.filter(t=>t.direction===d&&t.status==='completed'&&Date.parse(t.date)>=since).reduce((a,t)=>a+(+t.usd||0),0)*100)/100;
    const C=load('clients',[]);return json(res,200,{kyc:C.filter(c=>kycOf(c).status==='pending').length,invoices:load('invoices',[]).filter(i=>i.status==='awaiting_confirmation').length,withdrawals:load('withdrawals',[]).filter(w=>w.status==='pending').length,refunds:load('refunds',[]).filter(r=>r.status==='pending').length,active:C.filter(c=>c.status==='active').length,clients:C.length,in30:sum('in'),out30:sum('out')})}
  // site content + wallets/settings
  if(p==='/api/content'){if(m==='GET')return json(res,200,load('content',L.DEFAULTS));if(m==='PUT'){const c=clean(await body(req)),e=validContent(c);if(e)return json(res,400,{error:e});save('content',c);audit('admin','content.save','');return json(res,200,{ok:true})}}
  if(p==='/api/settings'){if(m==='GET')return json(res,200,L.settings());if(m==='PUT'){const s=clean(await body(req)),e=validSettings(s);if(e)return json(res,400,{error:e});save('settings',s);audit('admin','settings.save','wallets or invoice settings changed');return json(res,200,{ok:true})}}
  // clients
  if(m==='GET'&&p==='/api/clients')return json(res,200,load('clients',[]).map(pub).reverse());
  let mm=/^\/api\/clients\/([\w-]+)$/.exec(p);
  if(mm&&m==='PATCH'){const b=clean(await body(req)),C=load('clients',[]),c=C.find(x=>x.id===mm[1]);if(!c)return json(res,404,{error:'Not found'});let on=false;
    if(b.status!==undefined){if(!['pending','active','past_due','cancelled','refunded'].includes(b.status))return json(res,400,{error:'Bad status'});on=b.status==='active'&&c.status!=='active';c.status=b.status}
    if(b.trader!==undefined)c.trader=String(b.trader).slice(0,100);
    if(b.balance!==undefined){if(!num(b.balance,-1e9,1e9))return json(res,400,{error:'Bad balance'});c.balance=b.balance}
    if(b.paidUntil!==undefined){if(!b.paidUntil)c.paidUntil=null;else{const t=Date.parse(b.paidUntil);if(!isFinite(t))return json(res,400,{error:'Bad date'});c.paidUntil=t}}
    if(b.addPayout){const w=b.addPayout;if(!/^\d{4}-\d{2}-\d{2}$/.test(w.week)||!num(w.profit,-1e9,1e9))return json(res,400,{error:'Enter a date and a profit amount'});const cl=load('content',L.DEFAULTS).split.client;
      c.payouts.unshift({id:uid(),week:w.week,profit:w.profit,share:w.profit>0?Math.round(w.profit*cl)/100:0,status:w.profit>0?'available':'loss'})}
    if(b.removePayout)c.payouts=c.payouts.filter(x=>x.id!==b.removePayout||x.status==='requested'||x.status==='paid');
    save('clients',C);audit('admin','client.update',c.email);if(on)mail(c.email,'Your account is active','Hi '+c.name+', your '+c.plan.label+' account is now active.');return json(res,200,pub(c))}
  // KYC
  if(m==='GET'&&p==='/api/kyc'){const o={pending:0,rejected:1,approved:2};return json(res,200,load('clients',[]).filter(c=>kycOf(c).status!=='none'||Object.keys(kycOf(c).files).length).map(c=>({id:c.id,name:c.name,email:c.email,kyc:c.kyc})).sort((a,b)=>(o[a.kyc.status]??3)-(o[b.kyc.status]??3)))}
  mm=/^\/api\/kyc\/file\/([\w-]+)\/(\w+)$/.exec(p);
  if(mm&&m==='GET'){const c=UUID.test(mm[1])&&load('clients',[]).find(x=>x.id===mm[1]),f=c&&KINDS.includes(mm[2])&&kycOf(c).files[mm[2]];if(!f)return json(res,404,{error:'Not found'});
    try{const buf=L.dec(fs.readFileSync(path.join(L.DATA,'kyc',c.id,mm[2]+'.bin')));audit('admin','kyc.view',c.email+' '+mm[2]);return send(res,200,buf,'image/'+f.type,{'Content-Disposition':'inline'})}catch(e){return json(res,404,{error:'File missing or unreadable'})}}
  mm=/^\/api\/kyc\/([\w-]+)$/.exec(p);
  if(mm&&m==='POST'){const b=clean(await body(req)),C=load('clients',[]),c=C.find(x=>x.id===mm[1]);if(!c)return json(res,404,{error:'Not found'});const k=kycOf(c);
    const wipe=()=>{for(const kd of KINDS)try{fs.unlinkSync(path.join(L.DATA,'kyc',c.id,kd+'.bin'))}catch(e){}k.files={}};
    if(b.action==='approve'){if(k.status!=='pending')return json(res,400,{error:'Not awaiting review'});k.status='approved';k.decidedAt=iso();k.note='';mail(c.email,'Identity verified','Hi '+c.name+', your identity verification is approved. You can now request withdrawals.')}
    else if(b.action==='reject'){const n=String(b.note||'').trim();if(k.status!=='pending'||n.length<3)return json(res,400,{error:'Give a reason (at least 3 characters).'});k.status='rejected';k.decidedAt=iso();k.note=n.slice(0,500);wipe();mail(c.email,'Identity verification needs attention','Hi '+c.name+', we could not approve your verification: '+k.note+'. Please upload new documents from your account page.')}
    else if(b.action==='delete_files'){wipe()}
    else return json(res,400,{error:'Bad action'});
    save('clients',C);audit('admin','kyc.'+b.action,c.email);return json(res,200,{ok:true})}
  // crypto invoices
  if(m==='GET'&&p==='/api/invoices')return json(res,200,load('invoices',[]));
  mm=/^\/api\/invoices\/([\w-]+)$/.exec(p);
  if(mm&&m==='POST'){const b=clean(await body(req)),I=load('invoices',[]),inv=I.find(x=>x.id===mm[1]);if(!inv||!['awaiting_confirmation','awaiting_payment','expired'].includes(inv.status))return json(res,400,{error:'Cannot update this invoice'});
    if(b.action==='confirm'){if(!inv.txid)return json(res,400,{error:'No transaction ID submitted yet. Wait for the client or reject.'});
      const C=load('clients',[]),c=C.find(x=>x.id===inv.clientId);if(!c)return json(res,404,{error:'Client missing'});
      c.status=c.status==='refunded'?'refunded':'active';c.paidUntil=Math.max(Date.now(),c.paidUntil||0)+30*864e5;save('clients',C);
      inv.status='confirmed';inv.confirmedAt=iso();inv.note=String(b.note||'').slice(0,300);save('invoices',I);
      ledger({type:'payment_crypto',direction:'in',clientId:c.id,name:c.name,email:c.email,usd:inv.usd,coin:inv.coin+' ('+inv.network+')',amount:inv.amount,txid:inv.txid,note:'Invoice '+inv.ref+' '+inv.plan});
      audit('admin','invoice.confirm',inv.ref);mail(c.email,'Payment confirmed','Hi '+c.name+', we confirmed your payment ('+inv.amount+' '+inv.coin+'). Your plan is active until '+new Date(c.paidUntil).toDateString()+'.')}
    else if(b.action==='reject'){inv.status='rejected';inv.note=String(b.note||'').slice(0,300);inv.confirmedAt=iso();save('invoices',I);audit('admin','invoice.reject',inv.ref);mail(inv.email,'Payment not confirmed','Hi '+inv.name+', we could not confirm your crypto payment (ref '+inv.ref+').'+(inv.note?' Note: '+inv.note:'')+' Please contact support.')}
    else return json(res,400,{error:'Bad action'});return json(res,200,{ok:true})}
  // transactions ledger
  if(m==='GET'&&p==='/api/transactions')return json(res,200,load('transactions',[]));
  if(m==='GET'&&p==='/api/transactions.csv'){const cols=['date','type','direction','status','name','email','usd','coin','amount','txid','note'],T=load('transactions',[]);audit('admin','transactions.export','');
    return send(res,200,cols.join(',')+'\n'+T.map(t=>cols.map(c=>csvCell(t[c])).join(',')).join('\n'),'text/csv; charset=utf-8',{'Content-Disposition':'attachment; filename="transactions.csv"'})}
  if(m==='POST'&&p==='/api/transactions'){const b=clean(await body(req));if(!['payment_crypto','payment_card','withdrawal','refund','fee','adjustment'].includes(b.type)||!['in','out'].includes(b.direction)||!num(b.usd,0,1e9))return json(res,400,{error:'Choose a type, direction and a USD amount'});
    ledger({type:b.type,direction:b.direction,usd:b.usd,coin:String(b.coin||'').slice(0,60),amount:num(b.amount,0,1e15)?b.amount:'',txid:String(b.txid||'').slice(0,140),email:String(b.email||'').slice(0,150),name:String(b.name||'').slice(0,100),note:String(b.note||'').slice(0,300),manual:true});audit('admin','transaction.add',b.type+' '+b.usd);return json(res,200,{ok:true})}
  mm=/^\/api\/transactions\/([\w-]+)$/.exec(p);
  if(mm&&m==='PATCH'){const b=clean(await body(req)),T=load('transactions',[]),t=T.find(x=>x.id===mm[1]);if(!t)return json(res,404,{error:'Not found'});
    if(b.status!==undefined){if(!['completed','pending','failed','voided'].includes(b.status))return json(res,400,{error:'Bad status'});t.status=b.status}
    if(b.note!==undefined)t.note=String(b.note).slice(0,300);save('transactions',T);audit('admin','transaction.update',t.id);return json(res,200,{ok:true})}
  // withdrawals
  if(m==='GET'&&p==='/api/withdrawals')return json(res,200,load('withdrawals',[]));
  mm=/^\/api\/withdrawals\/([\w-]+)$/.exec(p);
  if(mm&&m==='PATCH'){const b=clean(await body(req)),W=load('withdrawals',[]),w=W.find(x=>x.id===mm[1]);if(!w||w.status!=='pending'||!['paid','rejected'].includes(b.status))return json(res,400,{error:'Cannot update this request'});
    const tx=String(b.txid||'').trim();if(b.status==='paid'&&!/^(0x)?[A-Za-z0-9]{10,140}$/.test(tx))return json(res,400,{error:'Enter the payout transaction ID to mark this paid.'});
    w.status=b.status;w.txid=tx;w.decided=iso();save('withdrawals',W);upd(C=>{const c=C.find(x=>x.id===w.clientId);if(c)c.payouts.forEach(x=>{if(x.wid===w.id)x.status=b.status==='paid'?'paid':'available'})});
    if(b.status==='paid')ledger({type:'withdrawal',direction:'out',clientId:w.clientId,name:w.name,email:w.email,usd:w.amount,coin:w.wallet?w.wallet.coin+' ('+w.wallet.network+')':'',txid:tx,note:w.wallet?'To '+w.wallet.address:''});
    audit('admin','withdrawal.'+b.status,w.email+' $'+w.amount);mail(w.email,b.status==='paid'?'Your withdrawal was paid':'Your withdrawal was not processed','Hi '+w.name+', your withdrawal of $'+w.amount.toFixed(2)+(b.status==='paid'?' was sent. Transaction ID: '+tx:' could not be processed. The funds are back in your available balance.'));return json(res,200,{ok:true})}
  // refunds
  if(m==='GET'&&p==='/api/refunds')return json(res,200,load('refunds',[]));
  mm=/^\/api\/refunds\/([\w-]+)$/.exec(p);
  if(mm&&m==='PATCH'){const b=clean(await body(req)),R=load('refunds',[]),r=R.find(x=>x.id===mm[1]);if(!r||r.status!=='pending'||!['approve','reject'].includes(b.action))return json(res,400,{error:'Cannot update this request'});let note=String(b.note||'').slice(0,500);
    if(b.action==='approve'){const c=load('clients',[]).find(x=>x.id===r.clientId);let how='manual';
      if(SK&&c&&c.stripe&&c.stripe.customer){try{const ch=await stripe('GET','/charges?limit=1&customer='+encodeURIComponent(c.stripe.customer));if(ch.data[0]){await stripe('POST','/refunds',{charge:ch.data[0].id},'refund-'+r.id);how='stripe'}
        if(c.stripe.subscription)await stripe('DELETE','/subscriptions/'+encodeURIComponent(c.stripe.subscription),null,'cancel-'+r.id)}catch(e){return json(res,502,{error:'Stripe error: '+e.message})}}
      if(how==='manual')note=(note+' Refund this client manually (crypto or bank) and record the transaction.').trim();
      upd(C=>{const x=C.find(y=>y.id===r.clientId);if(x)x.status='refunded'});r.status='approved';
      ledger({type:'refund',direction:'out',clientId:r.clientId,name:r.name,email:r.email,usd:c?c.plan.price:0,coin:how==='stripe'?'USD (Stripe)':'',txid:String(b.txid||'').slice(0,140),status:how==='stripe'||b.txid?'completed':'pending',note:'Refund '+r.plan})}
    else r.status='rejected';
    r.note=note;r.processed=iso();save('refunds',R);audit('admin','refund.'+b.action,r.email);mail(r.email,'Your refund request was '+r.status,'Hi '+r.name+', your refund request was '+r.status+'.'+(note&&b.action==='reject'?' Note: '+note:''));return json(res,200,{ok:true})}
  json(res,404,{error:'Not found'})
}catch(e){json(res,e.message==='too large'?413:400,{error:e.message==='too large'?'Request too large':'Bad request'})}}
module.exports=handle;
