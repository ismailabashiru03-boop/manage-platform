const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 10000;
app.use(express.json());
app.use(require('cors')());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/admin', express.static(path.join(__dirname, 'admin')));
app.use('/admin', express.static(path.join(__dirname, 'public')));
app.get('/api/health', (req,res)=> res.json({ok:true}));
app.get('/', (req,res)=>{
const p = path.join(__dirname,'public','index.html');
if(fs.existsSync(p)) return res.sendFile(p);
res.send('<h1>Manage Platform LIVE</h1><p><a href="/admin">Go to Admin</a></p>');
});
app.get('/admin', (req,res)=>{
const p1 = path.join(__dirname,'admin','index.html');
const p2 = path.join(__dirname,'public','index.html');
if(fs.existsSync(p1)) return res.sendFile(p1);
if(fs.existsSync(p2)) return res.sendFile(p2);
res.send('<h1>Admin</h1>');
});
app.listen(PORT, ()=> console.log('Server running on '+PORT));
