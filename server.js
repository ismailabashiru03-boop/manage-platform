const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req,res)=> res.json({ok:true, time: new Date()}));

app.get('/', (req,res)=>{
  try{
    const p = path.join(__dirname,'public','index.html');
    if(fs.existsSync(p)) return res.sendFile(p);
    return res.send('<h1>Manage Platform LIVE</h1><p><a href="/admin">Admin</a></p>');
  }catch(e){ res.send('Live'); }
});

app.get('/admin', (req,res)=>{
  const p = path.join(__dirname,'public','index.html');
  if(fs.existsSync(p)) return res.sendFile(p);
  res.send('<h1>Admin Panel Live</h1>');
});

app.listen(PORT, ()=> console.log('Server running on '+PORT));
