import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';

test('six clients: simultaneous accepts of distinct overlapping offers commit only once',async()=>{
 const app=createApp();await new Promise(r=>app.http.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${app.http.address().port}`;
 try{
  for(const sharedRole of ['buyer','seller']){
   const a=app.market.create();for(let i=0;i<6;i++)app.market.join(a.room,`P${i}`);
   app.market.adminAction(a.room,a.token,'draw');app.market.adminAction(a.room,a.token,'start');
   const room=app.market.room(a.room),bs=room.players.filter(p=>p.role==='buyer'),ss=room.players.filter(p=>p.role==='seller');
   const b1=bs[0],b2=sharedRole==='buyer'?bs[0]:bs[1],s1=ss[0],s2=sharedRole==='seller'?ss[0]:ss[1];
   const x=app.market.offer(a.room,s1.token,b1.id,25),y=app.market.offer(a.room,s2.token,b2.id,25);
   const res=await Promise.all([[x,b1],[y,b2]].map(async([id,b])=>{const response=await fetch(`${base}/api/rooms/${a.room}/respond`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${b.token}`},body:JSON.stringify({id,decision:'accept'})});return response.ok;}));
   assert.equal(res.filter(Boolean).length,1);assert.equal(room.trades.length,1);
   assert.equal(room.offers.filter(o=>o.status==='accepted').length,1);
   assert.equal(room.offers.filter(o=>o.status==='expired').length,1);
   assert.equal(room.players.reduce((n,p)=>n+p.count,0),2);
  }
 }finally{app.close();}
});
