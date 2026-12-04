// DigiMer lab status board. Rotates between instruments every ROTATE seconds.
// Public demo: all data is simulated from the DigiMer twin models.
//   ?rotate=30   seconds per page
const Q = new URLSearchParams(location.search);
const ROTATE = Math.max(5, +Q.get('rotate') || 30);
const $ = id => document.getElementById(id);
const clamp = (x,a=0,b=1) => Math.min(b,Math.max(a,x));
const lerp = (a,b,u) => a+(b-a)*u;
const smooth = u => { u = clamp(u); return u*u*(3-2*u); };
const hash = x => { const s = Math.sin(x*12.9898+78.233)*43758.5453; return (s-Math.floor(s))*2-1; };
const MINUS = '\u2212';
const fmt = (v,d=1) => (v==null||!isFinite(v)) ? '—' : (v<0?MINUS:'')+Math.abs(v).toFixed(d);
const mmss = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60;
  return h ? `${h} h ${String(m).padStart(2,'0')} min` : m ? `${m} min ${String(x).padStart(2,'0')} s` : `${x} s`; };
const T0 = Date.now()/1000;
const now = () => Date.now()/1000;

/* ======================= Flash DSC 1 (Mettler Toledo, STARe) ======================= */
const FDSC = (() => {
  const SEGS = [
    { name:'Start', dur:0.5, kind:'iso', T:30, cap:'Chip heaters hold the membranes above the −90 °C support.' },
    { name:'Erase history', dur:0.17, kind:'dyn', T0:30, T1:200, rate:1000, cap:'Heating at 1000 K/s melts the sample and removes its previous thermal history.' },
    { name:'Melt hold', dur:0.1, kind:'iso', T:200, cap:'Short hold in the melt.' },
    { name:'Quench to Tc', dur:0.12, kind:'dyn', T0:200, T1:null, rate:-1000, cap:'Cooling at 1000 K/s, fast enough that no crystals form before Tc.' },
    { name:'Isothermal at Tc', dur:10, kind:'iso', T:null, cap:'Held at Tc while the sample crystallizes. The exotherm follows Avrami kinetics.' },
    { name:'Cool', dur:0.13, kind:'dyn', T0:null, T1:-50, rate:-1000, cap:'Cool below Tg so the structure formed at Tc is frozen in.' },
    { name:'Analysis heating', dur:0.25, kind:'dyn', T0:-50, T1:200, rate:1000, cap:'The analysis scan: Tg step near −10 °C, then the crystals made at Tc melt.' },
    { name:'Return', dur:0.17, kind:'dyn', T0:200, T1:30, rate:-1000, cap:'Back to the start temperature.' },
    { name:'Save and next', dur:20, kind:'save', cap:'STARe stores the curve and loads the next method in the Tc sweep.' },
  ];
  const NRUN = 24, TC = i => 60 + i*3;                   // Tc sweep 60 … 129 °C
  const CYCLE = SEGS.reduce((s,x)=>s+x.dur,0);
  const START = T0 - 6*CYCLE - 9;                         // demo opens on run 7
  const MASS = 150e-9, DH = 90, TG = -10;
  const cp = T => 1.6 + 0.4*(0.5+0.5*Math.tanh((T-TG)/3));
  const tm = tc => 120 + 0.5*tc;                          // melting peak moves up with Tc

  function at(t){
    let e = t - START; const total = NRUN*CYCLE;
    e = ((e % (total+120)) + total + 120) % (total+120);
    if (e >= total) return { idle:true, left: total+120-e };
    const run = Math.floor(e/CYCLE); let u = e - run*CYCLE, k = 0;
    while (u >= SEGS[k].dur && k < SEGS.length-1){ u -= SEGS[k].dur; k++; }
    const s = SEGS[k], tc = TC(run);
    const T0s = s.T0 ?? tc, T1s = s.T1 ?? tc;
    let Tp = s.kind==='iso' ? (s.T ?? tc) : s.kind==='dyn' ? lerp(T0s, T1s, u/s.dur) : 30;
    const rate = s.kind==='dyn' ? s.rate : 0;
    let hf = -MASS*cp(Tp)*rate*1e3;
    if (k===4){ const x = u/2.5, L = Math.LN2; hf += MASS*DH*2.5*L/2.5*Math.pow(x,1.5)*Math.exp(-L*Math.pow(x,2.5))*1e3; }
    if (k===6) hf -= MASS*DH*0.55*rate*Math.exp(-0.5*((Tp-tm(tc))/6)**2)/(6*Math.sqrt(2*Math.PI))*1e3;
    hf += 0.0004*hash(t*577);
    const left = (NRUN-run-1)*CYCLE + (SEGS[k].dur-u) + SEGS.slice(k+1).reduce((a,b)=>a+b.dur,0);
    return { run, k, u, s, tc, Tp, rate, hf, Tss: -90 + 0.05*Math.sin(t) + 0.02*hash(t*31), left };
  }
  // heat flow vs chip temperature during the analysis heating of run i
  function scan(i){ const tc = TC(i), out = [];
    for (let T=-50; T<=200; T+=1.25){ let h = -MASS*cp(T)*1000*1e3 - MASS*DH*0.55*1000*Math.exp(-0.5*((T-tm(tc))/6)**2)/(6*Math.sqrt(2*Math.PI))*1e3; out.push([T,h]); }
    return out; }

  return {
    id:'fdsc', name:'Flash DSC 1', color:'#e8742c',
    sub:'Mettler Toledo · fast scanning chip calorimeter · STARe',
    room:'BURKE 130',
    live:null,
    state(t, alarm){
      const f = at(t);
      if (alarm){ f.Tss = -62.0; return { f, pill:['ALARM','var(--stop)'], why:'Support temperature out of range', alarm:'Sensor support at −62 °C, limit −85 °C. Check the intracooler.' }; }
      if (f.idle) return { f, pill:['IDLE','var(--idle)'], why:`Tc sweep finished · next sweep in ${mmss(f.left)}` };
      return { f, pill:['RUNNING','var(--go)'], why:`Tc sweep · run ${f.run+1} of ${NRUN}` };
    },
    now(f){ if (f.idle) return { lbl:'NOTHING RUNNING', step:'Waiting for the next sample', cap:'The chip sits at the support temperature. The intracooler stays on.', p:1, a:'', b:'' };
      return { lbl:`RUN ${f.run+1} OF ${NRUN} · Tc = ${f.tc} °C · STEP ${f.k+1} OF ${SEGS.length}`, step:f.s.name, cap:f.s.cap,
        p:(f.run + (SEGS.slice(0,f.k).reduce((a,b)=>a+b.dur,0)+f.u)/CYCLE)/NRUN, a:`${f.run} of ${NRUN} runs done`, b:`${mmss(f.left)} left in the sweep` }; },
    readouts(f){ return [
      ['Sensor support', fmt(f.Tss ?? -90,1), '°C'],
      ['Chip temperature', f.idle ? fmt(-89.7,1) : fmt(f.Tp,1), '°C'],
      ['Scan rate', f.idle ? '0' : (f.rate ? (f.rate>0?'+':MINUS)+Math.abs(f.rate) : '0'), 'K/s'],
      ['Heat flow', f.idle ? fmt(0,3) : fmt(f.hf,3), 'mW'],
      ['Tc this run', f.idle ? '—' : f.tc, '°C'],
      ['Sample mass', '150', 'ng'],
    ]; },
    strip(f){ return SEGS.map((s,i)=>({ name:s.name, n:i+1, st: f.idle ? 'done' : i<f.k ? 'done' : i===f.k ? 'on' : '' })); },
    chart:{ title:'ANALYSIS HEATING · LAST 5 RUNS', key:[['Newest run','#e8742c'],['Earlier runs','#c9bfb3']],
      draw(g,W,H,f){
        const done = f.idle ? NRUN : f.run + (f.k>6 ? 1 : 0);
        const runs = []; for (let i=Math.max(0,done-5); i<done; i++) runs.push(i);
        plotXY(g,W,H,{ x:[-50,200], y:[-0.85,-0.15], xl:'Chip temperature / °C', yl:'Heat flow / mW (exo up)', xt:[-50,0,50,100,150,200], yt:[-0.8,-0.6,-0.4,-0.2],
          series: runs.map((r,j)=>({ pts:scan(r), c: j===runs.length-1 ? '#e8742c' : '#c9bfb3', w: j===runs.length-1 ? 3 : 2, label: `Tc ${TC(r)} °C` })),
          empty: runs.length ? null : 'First run in progress. Curves appear after each analysis scan.' });
      } },
  };
})();

/* ======================= MCR 702 (Anton Paar, RheoCompass) ======================= */
const MCR = (() => {
  const MODES = []; for (let i=0;i<9;i++){ const l = Math.pow(10,-4+i*0.55); MODES.push([l, 9.0e4*Math.pow(l/1e-4,-0.42)*Math.exp(-l/1.2)]); }
  const Glin = w => { let a=0,b=0; for (const [l,g] of MODES){ const x=w*l; a+=g*x*x/(1+x*x); b+=g*x/(1+x*x); } return [a,b]; };
  const NPTS = 19, W0 = 628, W1 = 0.1;
  const wAt = i => W0*Math.pow(W1/W0, i/(NPTS-1));
  const ptDur = w => Math.max(12, 6*2*Math.PI/w);       // about 6 cycles per point, at least 12 s
  const FREQ_DUR = Array.from({length:NPTS},(_,i)=>ptDur(wAt(i))).reduce((a,b)=>a+b,0);
  const SEGS = [
    { kind:'prep', name:'Heat and zero gap', dur:900, cap:'The CTD 450 heats the empty plates to 190 °C under nitrogen and sets zero gap at test temperature.' },
    { kind:'load', name:'Load sample', dur:300, cap:'A pressed disc goes on the lower plate and the head comes down to the 1.075 mm trim gap.' },
    { kind:'trim', name:'Trim and set gap', dur:240, cap:'Excess melt is trimmed, then the head moves to the 1.000 mm measuring gap. T-Ready waits for a stable temperature.' },
    { kind:'time', name:'Time sweep', dur:600, cap:'1 % strain at 10 rad/s for 10 minutes to check that the melt is thermally stable.' },
    { kind:'amp', name:'Amplitude sweep', dur:19*15, cap:'Strain rises from 0.1 to 100 % at 10 rad/s to find the linear range.' },
    { kind:'freq', name:'Frequency sweep', dur:FREQ_DUR, cap:'At 1 % strain the frequency steps down from 628 to 0.1 rad/s.' },
    { kind:'creep', name:'Creep', dur:120, cap:'Constant stress of 50 Pa. The compliance grows with slope 1 once the melt flows.' },
    { kind:'rec', name:'Recovery', dur:300, cap:'Stress released. The melt springs back by its recoverable strain.' },
    { kind:'unload', name:'Lift and clean', dur:90, cap:'The head lifts while the melt is hot and the plates are cleaned.' },
  ];
  let acc = 0; SEGS.forEach(s => { s.start = acc; acc += s.dur; });
  const TOTAL = acc, IDLE = 600;
  const START = T0 - (SEGS[5].start + FREQ_DUR*0.18);   // demo opens in the frequency sweep
  const TSET = 190, R = 0.0125, KM = Math.PI*R**3/2;    // PP25: torque = stress·πR³/2

  function at(t){
    let e = t - START; e = ((e % (TOTAL+IDLE)) + TOTAL + IDLE) % (TOTAL+IDLE);
    if (e >= TOTAL) return { idle:true, left: TOTAL+IDLE-e, T: TSET + 0.03*hash(t), gap:30, FN:0.002*hash(t*7), M:0 };
    let k = 0; while (k < SEGS.length-1 && e >= SEGS[k].start + SEGS[k].dur) k++;
    const s = SEGS[k], u = e - s.start;
    const f = { k, s, u, e, T: TSET + 0.02*hash(t*3), gap:1.000, FN:0.004*hash(t*577), M:0, w:null, g:null, Gp:null, Gpp:null, pts:[], left: TOTAL - e };
    if (s.kind==='prep'){ f.T = TSET - (TSET-25)*Math.exp(-u/160); f.gap = u<780 ? 30 : lerp(30,0,smooth((u-780)/60)); }
    if (s.kind==='load'){ f.T = TSET - 9*Math.exp(-u/40)*(u>10?1:u/10); f.gap = u<20 ? lerp(30,2,u/20) : 1.075+0.925*Math.exp(-(u-20)/25); f.FN += u>20 ? 2.2*Math.exp(-(u-20)/60) : 0; }
    if (s.kind==='trim'){ f.gap = u<60 ? 1.075 : lerp(1.075,1.000,smooth((u-60)/60)); f.FN += 0.3*Math.exp(-u/30) + (u>60 ? 0.4*Math.exp(-Math.max(0,u-90)/30) : 0); }
    if (s.kind==='time'){ f.w = 10; f.g = 1; const [a,b] = Glin(10); f.Gp = a*(1-0.02*u/600); f.Gpp = b; }
    if (s.kind==='amp'){ const i = Math.min(18, Math.floor(u/15)); f.w = 10; f.g = 0.1*Math.pow(1000, i/18); const [a,b] = Glin(10);
      const nl = gg => [a/Math.pow(1+(gg/25)**2,0.35), b/Math.pow(1+(gg/40)**2,0.22)];
      [f.Gp,f.Gpp] = nl(f.g); for (let j=0;j<=i;j++){ const gg = 0.1*Math.pow(1000,j/18); const [x,y]=nl(gg); f.pts.push([gg,x,y]); } }
    if (s.kind==='freq'){ let v = u, i = 0; while (i < NPTS-1 && v >= ptDur(wAt(i))){ v -= ptDur(wAt(i)); i++; }
      f.w = wAt(i); f.g = 1; [f.Gp,f.Gpp] = Glin(f.w); for (let j=0;j<=i;j++){ const [x,y] = Glin(wAt(j)); f.pts.push([wAt(j),x,y]); } f.pt = i; }
    if (s.kind==='creep'){ f.sigma = 50; f.M = 50*KM; }
    if (s.kind==='unload'){ f.gap = lerp(1.000,30,smooth(u/60)); f.FN -= u<40 ? 2.0*Math.sin(Math.PI*u/40) : 0; }
    if (f.Gp != null){ const Gs = Math.hypot(f.Gp,f.Gpp); f.M = Gs*(f.g/100)*KM; f.FN += 0.03; }
    return f;
  }

  return {
    id:'mcr', name:'MCR 702', color:'#3d8fd6',
    sub:'Anton Paar · rotational rheometer · CTD 450 · PP25',
    room:'PLASTICS LAB',
    state(t, alarm){
      const f = at(t);
      if (alarm){ f.FN = 48.6; return { f, pill:['ALARM','var(--stop)'], why:'Normal force limit reached', alarm:'Normal force 48.6 N, limit 45 N. Test stopped. Check the gap and the sample.' }; }
      if (f.idle) return { f, pill:['IDLE','var(--idle)'], why:`Run finished · oven held at ${TSET} °C` };
      return { f, pill:['RUNNING','var(--go)'], why:`iPP melt at ${TSET} °C · step ${f.k+1} of ${SEGS.length}` };
    },
    now(f){ if (f.idle) return { lbl:'NOTHING RUNNING', step:'Ready for the next sample', cap:'The oven holds 190 °C under nitrogen. Plates are clean.', p:1, a:'', b:`next run in ${mmss(f.left)}` };
      let lbl = `STEP ${f.k+1} OF ${SEGS.length}`;
      if (f.s.kind==='freq') lbl += ` · POINT ${f.pt+1} OF ${NPTS} · ω = ${f.w.toPrecision(3)} rad/s`;
      if (f.s.kind==='amp') lbl += ` · γ = ${f.g.toPrecision(2)} %`;
      return { lbl, step:f.s.name, cap:f.s.cap, p:f.e/TOTAL, a:`${f.s.name} ${Math.round(100*f.u/f.s.dur)} % done`, b:`${mmss(f.left)} left in the run` }; },
    readouts(f){ return [
      ['Temperature', fmt(f.T,1), '°C'],
      ['Gap', f.gap>=10 ? fmt(f.gap,1) : fmt(f.gap,3), 'mm'],
      ['Normal force', fmt(f.FN,2), 'N'],
      ['Torque', f.M ? fmt(f.M*1e6,0) : '0', 'µN·m'],
      ["G′ storage modulus", f.Gp!=null ? fmt(f.Gp/1000,2) : '—', 'kPa'],
      ['G″ loss modulus', f.Gpp!=null ? fmt(f.Gpp/1000,2) : '—', 'kPa'],
    ]; },
    strip(f){ return SEGS.map((s,i)=>({ name:s.name, n:i+1, st: f.idle ? 'done' : i<f.k ? 'done' : i===f.k ? 'on' : '' })); },
    chart:{ title:'CURRENT TEST', key:[["G′",'#3d8fd6'],['G″','#e8742c']],
      draw(g,W,H,f,t){
        if (f.s && (f.s.kind==='freq' || f.s.kind==='amp')){
          const isF = f.s.kind==='freq';
          this.title = isF ? 'FREQUENCY SWEEP · G′ AND G″ VS ANGULAR FREQUENCY' : 'AMPLITUDE SWEEP · G′ AND G″ VS STRAIN';
          plotLog(g,W,H,{ x: isF ? [0.1,1000] : [0.1,100], y:[10,1e5], xl: isF ? 'Angular frequency ω / rad/s' : 'Strain γ / %', yl:'Modulus / Pa', pts:f.pts });
        } else {
          this.title = 'LAST 20 MIN · TEMPERATURE AND NORMAL FORCE';
          const T = [], N = []; for (let i=0;i<=240;i++){ const tt = t - 1200 + i*5; const ff = at(tt); T.push([i*5/60-20, ff.T]); N.push([i*5/60-20, ff.FN]); }
          plotTrend(g,W,H,T,N);
        }
      } },
  };
})();

const INSTR = [FDSC, MCR];

/* ======================= drawing ======================= */
function setup(cv){ const r = cv.getBoundingClientRect(), d = window.devicePixelRatio||1;
  cv.width = Math.round(r.width*d); cv.height = Math.round(r.height*d); const g = cv.getContext('2d'); g.setTransform(d,0,0,d,0,0); return [g, r.width, r.height]; }
function unit(){ const t = document.createElement('div'); t.style.width = 'calc(1000*var(--u))'; document.body.appendChild(t); const w = t.getBoundingClientRect().width/1000; t.remove(); return w; }
let UPX = 1;
function frame(g,W,H){ const m = { l:110*UPX, r:30*UPX, t:20*UPX, b:70*UPX }; return m; }
function axes(g,W,H,m,xl,yl){
  g.strokeStyle = '#17191c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(m.l,m.t); g.lineTo(m.l,H-m.b); g.lineTo(W-m.r,H-m.b); g.stroke();
  g.fillStyle = '#62676e'; g.font = `500 ${20*UPX}px Arial, sans-serif`; g.textAlign = 'center';
  g.fillText(xl, (m.l+W-m.r)/2, H-14*UPX);
  g.save(); g.translate(26*UPX,(m.t+H-m.b)/2); g.rotate(-Math.PI/2); g.fillText(yl,0,0); g.restore();
}
function grid(g,m,W,H,x,y,horiz){ g.strokeStyle = '#e8e6df'; g.lineWidth = 1; g.beginPath();
  if (horiz) { g.moveTo(m.l,y); g.lineTo(W-m.r,y); } else { g.moveTo(x,m.t); g.lineTo(x,H-m.b); } g.stroke(); }
function plotXY(g,W,H,o){
  const m = frame(), px = x => m.l + (x-o.x[0])/(o.x[1]-o.x[0])*(W-m.l-m.r), py = y => H-m.b - (y-o.y[0])/(o.y[1]-o.y[0])*(H-m.t-m.b);
  g.font = `${18*UPX}px Arial, sans-serif`; g.fillStyle = '#62676e';
  o.xt.forEach(v => { grid(g,m,W,H,px(v),0,false); g.textAlign='center'; g.fillText(fmt(v,0), px(v), H-m.b+26*UPX); });
  o.yt.forEach(v => { grid(g,m,W,H,0,py(v),true); g.textAlign='right'; g.fillText(fmt(v,2), m.l-10*UPX, py(v)+6*UPX); });
  axes(g,W,H,m,o.xl,o.yl);
  if (o.empty){ g.fillStyle='#62676e'; g.font=`500 ${24*UPX}px Arial, sans-serif`; g.textAlign='center'; g.fillText(o.empty,(m.l+W-m.r)/2,(m.t+H-m.b)/2); return; }
  g.save(); g.beginPath(); g.rect(m.l,m.t,W-m.l-m.r,H-m.t-m.b); g.clip();
  o.series.forEach(s => { g.strokeStyle = s.c; g.lineWidth = s.w*UPX; g.beginPath(); s.pts.forEach(([x,y],i)=> i? g.lineTo(px(x),py(y)) : g.moveTo(px(x),py(y))); g.stroke(); });
  g.restore();
  const last = o.series[o.series.length-1]; if (last){ const pk = last.pts.reduce((a,b)=> b[1]<a[1]?b:a);
    g.fillStyle = '#e8742c'; g.font = `600 ${22*UPX}px Arial, sans-serif`; g.textAlign='right'; g.fillText(`${last.label} · melting peak ${fmt(pk[0],0)} °C`, px(pk[0]-30), py(pk[1])+8*UPX); }
}
function plotLog(g,W,H,o){
  const m = frame(), L = Math.log10, px = x => m.l + (L(x)-L(o.x[0]))/(L(o.x[1])-L(o.x[0]))*(W-m.l-m.r), py = y => H-m.b - (L(y)-L(o.y[0]))/(L(o.y[1])-L(o.y[0]))*(H-m.t-m.b);
  g.font = `${18*UPX}px Arial, sans-serif`; g.fillStyle = '#62676e';
  for (let e=Math.ceil(L(o.x[0])); e<=L(o.x[1]); e++){ const v = 10**e; grid(g,m,W,H,px(v),0,false); g.textAlign='center'; g.fillText(v>=1? String(v) : v.toString(), px(v), H-m.b+26*UPX); }
  for (let e=Math.ceil(L(o.y[0])); e<=L(o.y[1]); e++){ const v = 10**e; grid(g,m,W,H,0,py(v),true); g.textAlign='right'; g.fillText('10'+sup(e), m.l-10*UPX, py(v)+6*UPX); }
  axes(g,W,H,m,o.xl,o.yl);
  [[1,'#3d8fd6'],[2,'#e8742c']].forEach(([j,c]) => {
    g.strokeStyle = c; g.lineWidth = 2*UPX; g.beginPath(); o.pts.forEach((p,i)=> i? g.lineTo(px(p[0]),py(p[j])) : g.moveTo(px(p[0]),py(p[j]))); g.stroke();
    o.pts.forEach((p,i) => { g.fillStyle = c; g.beginPath(); g.arc(px(p[0]),py(p[j]), (i===o.pts.length-1 ? 11 : 7)*UPX, 0, 7); g.fill(); });
  });
  const p = o.pts[o.pts.length-1]; if (p){ g.strokeStyle='rgba(23,25,28,.35)'; g.setLineDash([6*UPX,6*UPX]); g.beginPath(); g.moveTo(px(p[0]),m.t); g.lineTo(px(p[0]),H-m.b); g.stroke(); g.setLineDash([]); }
}
const sup = e => String(e).split('').map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'['0123456789'.indexOf(c)] || (c==='-'?'⁻':c)).join('');
function plotTrend(g,W,H,T,N){
  const m = frame(); m.r = 110*UPX;
  const px = x => m.l + (x+20)/20*(W-m.l-m.r);
  const tmin = Math.min(...T.map(p=>p[1])), tmax = Math.max(...T.map(p=>p[1]));
  const tlo = Math.floor(Math.min(tmin, 185)/5)*5, thi = Math.ceil(Math.max(tmax,195)/5)*5;
  const pyT = y => H-m.b - (y-tlo)/(thi-tlo)*(H-m.t-m.b), pyN = y => H-m.b - (y+3)/6*(H-m.t-m.b);
  g.font = `${18*UPX}px Arial, sans-serif`; g.fillStyle = '#62676e';
  [-20,-15,-10,-5,0].forEach(v => { grid(g,m,W,H,px(v),0,false); g.textAlign='center'; g.fillText(v? fmt(v,0)+' min' : 'now', px(v), H-m.b+26*UPX); });
  for (let v=tlo; v<=thi; v+= (thi-tlo>30?25:5)){ grid(g,m,W,H,0,pyT(v),true); g.textAlign='right'; g.fillStyle='#e8742c'; g.fillText(v, m.l-10*UPX, pyT(v)+6*UPX); }
  [-3,0,3].forEach(v => { g.textAlign='left'; g.fillStyle='#3d8fd6'; g.fillText(fmt(v,0), W-m.r+12*UPX, pyN(v)+6*UPX); });
  axes(g,W,H,m,'Time','Temperature / °C');
  g.save(); g.translate(W-24*UPX,(m.t+H-m.b)/2); g.rotate(Math.PI/2); g.fillStyle='#62676e'; g.textAlign='center'; g.fillText('Normal force / N',0,0); g.restore();
  [[N,pyN,'#3d8fd6',2],[T,pyT,'#e8742c',3]].forEach(([d,py,c,w]) => { g.strokeStyle=c; g.lineWidth=w*UPX; g.beginPath(); d.forEach(([x,y],i)=> i? g.lineTo(px(x),py(y)) : g.moveTo(px(x),py(y))); g.stroke(); });
}

/* ======================= page ======================= */
let idx = 0, pageStart = now(), paused = false, alarms = { fdsc:false, mcr:false };
function build(){
  const I = INSTR[idx];
  const key = I.id==='mcr' ? [["G′",'#3d8fd6'],['G″','#e8742c']] : I.chart.key;
  $('page').innerHTML = `
    <div class="ident"><div class="lbl">${I.room} · ${idx+1} OF ${INSTR.length}</div><h1>${I.name}</h1><div class="sub">${I.sub}</div></div>
    <div class="state"><span class="pill" id="pill"><i></i><span id="pill-t"></span></span><div class="why" id="why"></div></div>
    <div id="alarm-slot" style="display:none"></div>
    <div class="left">
      <div class="now"><div class="lbl" id="n-lbl"></div><div class="step" id="n-step"></div><div class="cap" id="n-cap"></div>
        <div class="prog"><b id="n-p"></b></div><div class="progrow"><span id="n-a"></span><span id="n-b"></span></div></div>
      <div class="ro" id="ro"></div>
    </div>
    <div class="right"><div class="machine" id="machine"><img src="img/${I.id}.jpg" alt="${I.name} digital twin"><span class="tag">DIGIMER 3D TWIN</span><span class="badge" id="badge"><i></i><span id="badge-t"></span></span></div></div>
    <div class="strip" id="strip"></div>`;
  $('pager').innerHTML = INSTR.map((x,i)=>`<span class="${i===idx?'on':''}"><i style="--c:${alarms[x.id]?'var(--stop)':x.color}"></i>${x.name.toUpperCase()}</span>`).join('');
  UPX = unit();
  tick(true);
}
function tick(first){
  const I = INSTR[idx], t = now(), S = I.state(t, alarms[I.id]), f = S.f;
  const p = $('pill'); p.style.setProperty('--c', S.pill[1]); $('pill-t').textContent = S.pill[0]; $('why').textContent = S.why;
  const slot = $('alarm-slot');
  if (S.alarm){ slot.style.display = ''; slot.className = 'alarmbar'; slot.innerHTML = `${S.alarm}<span>PAGE PINNED UNTIL CLEARED · PRESS A</span>`; }
  else slot.style.display = 'none';
  document.querySelector('.board').classList.toggle('alarm', !!S.alarm);
  const n = I.now(f);
  $('n-lbl').textContent = n.lbl; $('n-step').textContent = n.step; $('n-cap').textContent = n.cap;
  $('n-p').style.width = (100*clamp(n.p)).toFixed(1)+'%'; $('n-a').textContent = n.a; $('n-b').textContent = n.b;
  $('ro').innerHTML = I.readouts(f).map(([l,v,u])=>`<div><div class="v">${v}<small>${u}</small></div><div class="l">${l.toUpperCase()}</div></div>`).join('');
  $('strip').innerHTML = I.strip(f).map(s=>`<div class="${s.st}"><b>${String(s.n).padStart(2,'0')}</b>${s.name}</div>`).join('');
  const b = $('badge'); b.style.setProperty('--c', S.pill[1]); $('badge-t').textContent = `${S.pill[0]} · ${n.step}`;
  $('machine').classList.toggle('alarm', !!S.alarm);
  const d = new Date(); $('updated').textContent = 'UPDATED ' + d.toLocaleTimeString('en-US',{hour12:false});
}
function go(i){ const pg = $('page'); pg.classList.add('fade'); setTimeout(()=>{ idx = (i+INSTR.length)%INSTR.length; pageStart = now(); build(); pg.classList.remove('fade'); }, 350); }
function pinned(){ return Object.entries(alarms).find(([k,v])=>v); }

setInterval(() => {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString('en-US',{hour12:false});
  $('date').textContent = d.toLocaleDateString('en-US',{weekday:'short', month:'short', day:'numeric'}).toUpperCase();
  const pin = pinned();
  if (pin && INSTR[idx].id !== pin[0]) { go(INSTR.findIndex(x=>x.id===pin[0])); return; }
  const el = now() - pageStart;
  $('rot-bar').style.width = (pin ? 100 : 100*clamp(el/ROTATE)).toFixed(2)+'%';
  document.querySelector('.rot').classList.toggle('paused', paused);
  if (paused) pageStart = now() - el;
  if (!pin && !paused && el >= ROTATE) go(idx+1);
}, 100);
setInterval(() => tick(), 500);

addEventListener('keydown', e => {
  if (e.key==='ArrowRight') go(idx+1);
  else if (e.key==='ArrowLeft') go(idx-1);
  else if (e.key===' ') { paused = !paused; e.preventDefault(); }
  else if (e.key==='a' || e.key==='A') { const id = INSTR[idx].id; const was = alarms[id]; alarms = { fdsc:false, mcr:false }; alarms[id] = !was; build(); }
});
setTimeout(()=> $('fs-hint').classList.add('gone'), 12000);
addEventListener('resize', () => build());

// public copy: simulated data only, no instrument connection

document.fonts?.ready.then(build); build();
