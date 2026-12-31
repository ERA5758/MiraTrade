import assert from 'node:assert';
// Logika dicerminkan dari dailyGuard.ts untuk tes node murni.
const wibDayStartMs=(nowMs)=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(nowMs));const g=t=>Number(p.find(x=>x.type===t)?.value||0);return Date.UTC(g('year'),g('month')-1,g('day'))-7*3600000;};
const isBot=c=>/^MiraTrade-BOT-\d{3,4}$/.test(String(c||'').trim());
function evaluate(c,realized,floating,balance){const dailyPnl=Number((realized+floating).toFixed(2));const profitLimit=c.profitEnabled?(c.profitUnit==='PCT'?Number((balance*c.profitPct/100).toFixed(2)):c.profitAmount):0;const lossLimit=c.maxLossEnabled?c.maxLoss:0;return{hit:lossLimit>0&&dailyPnl<=-lossLimit?'LOSS':profitLimit>0&&dailyPnl>=profitLimit?'PROFIT':null,dailyPnl,profitLimit,lossLimit};}
const idr={profitEnabled:true,profitUnit:'USD',profitAmount:50000,profitPct:2,maxLossEnabled:true,maxLoss:50000};
// capai loss IDR: tertutup -30rb + floating -25rb
assert.equal(evaluate(idr,-30000,-25000,500000).hit,'LOSS');
// belum capai
assert.equal(evaluate(idr,-30000,-10000,500000).hit,null);
// floating menolong
assert.equal(evaluate(idr,-60000,20000,500000).hit,null);
// capai profit IDR
assert.equal(evaluate(idr,40000,15000,500000).hit,'PROFIT');
// profit persen
assert.equal(evaluate({...idr,profitUnit:'PCT',profitPct:10},50000,0,500000).hit,'PROFIT');
// nonaktif
assert.equal(evaluate({...idr,profitEnabled:false,maxLossEnabled:false},999999,-999999,500000).hit,null);
// posisi manual selamat: hanya komentar bot yang dipilih
const positions=[{id:'1',comment:'MiraTrade-BOT-015',unrealizedProfit:-20000},{id:'2',comment:'',unrealizedProfit:-999999},{id:'3',comment:'manual',unrealizedProfit:5000}];
assert.deepEqual(positions.filter(p=>isBot(p.comment)).map(p=>p.id),['1']);
assert.equal(positions.filter(p=>isBot(p.comment)).reduce((s,p)=>s+p.unrealizedProfit,0),-20000);
// reset WIB: 00.30 WIB 31 Des = 17.30 UTC 30 Des, awal hari 17.00 UTC 30 Des
assert.equal(wibDayStartMs(Date.UTC(2026,11,30,17,30)),Date.UTC(2026,11,30,17,0));
assert.equal(wibDayStartMs(Date.UTC(2026,11,30,16,59)),Date.UTC(2026,11,29,17,0));
console.log('dailyGuard: semua tes lolos');
// Kunci dibuka bila batas dinaikkan dan P&L belum mencapai batas baru:
// kasus 31 Des 2026 P&L bot -51.510, batas lama 50.000 -> baru 100.000.
const shouldUnlock=(lock,c,ev)=>{if(ev.hit)return false;const cur=lock.hit==='LOSS'?ev.lossLimit:ev.profitLimit;if(typeof lock.limit==='number'&&lock.limit>0)return cur===0||cur>lock.limit;return c.updatedAt>lock.at;};
const cfg100={...idr,profitAmount:100000,maxLoss:100000,updatedAt:2000};
assert.equal(shouldUnlock({hit:'LOSS',at:1000,limit:50000},cfg100,evaluate(cfg100,-51510,0,521141)),true);
// batas tidak diubah: tetap terkunci walau floating pulih
assert.equal(shouldUnlock({hit:'LOSS',at:1000,limit:50000},idr,evaluate(idr,-40000,0,500000)),false);
// batas baru tetap tercapai: tetap terkunci
assert.equal(shouldUnlock({hit:'LOSS',at:1000,limit:50000},cfg100,evaluate(cfg100,-100000,0,521141)),false);
// kunci lama tanpa limit + panel sinkron sesudahnya + belum capai batas baru
assert.equal(shouldUnlock({hit:'LOSS',at:1000},cfg100,evaluate(cfg100,-51510,0,521141)),true);
// profit/loss satu definisi P&L bot: +21.141 manual tidak menutup -51.510 bot
assert.equal(evaluate(cfg100,-51510,0,521141).dailyPnl,-51510);
console.log('dailyGuard unlock: semua tes lolos');
