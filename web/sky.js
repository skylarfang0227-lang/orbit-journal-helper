// Keep the detailed surface static and update only the orbit markers and the sparse star field.
const sky = (() => {
  const canvas = document.getElementById('stars'), ctx = canvas.getContext('2d')
  const front = document.getElementById('orbitFront'), back = document.getElementById('orbitBack')
  const orbit = (rx,ry,angle,opacity,dash='') => {
    const path = side => `<path d="M ${-rx} 0 A${rx} ${ry} 0 0 ${side} ${rx} 0" transform="rotate(${angle})" fill="none" stroke="white" stroke-opacity="${opacity}" stroke-width=".68" stroke-dasharray="${dash || 'none'}"/>`
    return [path(1),path(0)]
  }
  const rings=[orbit(309,73,-24,.47),orbit(298,69,-24,.26,'1 4'),orbit(241,240,0,.17,'1 6.55')]
  let ticks=''
  for(let i=0;i<120;i++){
    const major=i%10===0
    ticks+=`<path transform="rotate(${3*i})" d="M0 -202v${major?-10:-3}" stroke="white" opacity="${major?.45:.20}" stroke-width="1"/>`
  }
  const body = '<circle id="sat" r="4.7" fill="white"/><circle id="halo" r="9" fill="none" stroke="white" stroke-opacity=".5"/><circle id="pin" r="2.7" fill="white"/>'
  const frame = (side,markers)=>`<svg viewBox="-180 -180 360 360">${rings.map(x=>x[side]).join('')}${markers}</svg>`
  back.innerHTML=frame(0,ticks+body.replaceAll('id="','id="back-'))
  front.innerHTML=frame(1,body)
  let showOrbit=false,w,h,stars=[],elapsed=0,paused=false,moving=true,fps=24,frameId,last=0
  function resize(){
    const d=Math.min(1.5,window.devicePixelRatio||1,2400/Math.max(innerWidth,innerHeight))
    w=canvas.width=Math.round(innerWidth*d)
    h=canvas.height=Math.round(innerHeight*d)
    let seed=777
    const rnd=()=>((seed=Math.imul(seed,48271)>>>0)/4294967296)
    const unit=Math.min(w/1440,h/900)
    stars=Array.from({length:940},(_,j)=>({
      x:rnd(),y:rnd(),size:(.37+Math.pow(rnd(),5)*1.08)*unit,
      speed:rnd()*.16+.04,peak:rnd()*.56+.28,phase:rnd()*6.28,flare:j%69===0
    }))
    draw()
  }
  function marker(id,t,a,b,angle){
    const x=a*Math.cos(t),y=b*Math.sin(t)
    for(const prefix of ['','back-']){
      const dot=document.getElementById(prefix+id)
      dot.style.display=(prefix?y<0:y>=0)?'':'none'
      dot.setAttribute('transform',`rotate(${angle}) translate(${x} ${y})`)
    }
  }
  function draw(){
    ctx.clearRect(0,0,w,h)
    ctx.fillStyle='white'
    const t=elapsed/1000
    for(const s of stars){
      const x=((s.x+s.speed*t*.003)%1)*w,y=h*s.y
      const fade=Math.max(.115,Math.min(1,(.29-Math.abs(x/w-.5))*12))
      ctx.globalAlpha=fade*s.peak*(.69+.3*Math.sin(s.phase+t*s.speed*4))
      const r=s.size
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
      if(s.flare){
        ctx.globalAlpha*=.65
        ctx.fillRect(x-r*4,y-.42,r*8,.84);ctx.fillRect(x-.42,y-r*4,.84,r*8)
      }
    }
    if(!showOrbit)return
    marker('sat',.44+t*.043,309,73,-24)
    marker('halo',.44+t*.043,309,73,-24)
    marker('pin',2.93+t*.043,309,73,-24)
  }
  function animate(now){
    if(now-last>=1000/fps-1){
      elapsed+=Math.min(200,now-last);last=now;draw()
    }
    frameId=requestAnimationFrame(animate)
  }
  function update(){
    cancelAnimationFrame(frameId)
    if(!paused && moving && !document.hidden){last=performance.now();frameId=requestAnimationFrame(animate)}
  }
  window.addEventListener('resize',resize)
  document.addEventListener('visibilitychange',update)
  resize()
  return {
    orbit(on){showOrbit=on;draw()},
    motion(on){moving=on;update()},
    pause(on){paused=on;update()},
    fps(value){fps=Math.max(1,Math.min(24,Number(value)||24))}
  }
})()
