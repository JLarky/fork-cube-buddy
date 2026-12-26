// Independent cubie geometry. Rotate both sticker normals and positions.
import { runnerImport } from 'vite'
import { axes, faces, rotate } from '../tests/cube-view.mjs'
const { OwnTurns }=(await runnerImport('./src/learn/own-turns.ts',{configFile:false})).module
let seed=719391
const rand=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32
const pick=a=>a[Math.floor(rand()*a.length)]
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const spin=(p,a)=>a.map((x,i)=>x*dot(p,a)+p[(i+1)%3]*a[(i+2)%3]-p[(i+2)%3]*a[(i+1)%3])
for(const n of [5,7]){
 const h=n>>1,k=n*n
 const tiles=[...faces].flatMap(f=>{
  const {out,right,down}=axes(f)
  return Array.from({length:k},(_,i)=>[out,out.map((v,j)=>v*h+right[j]*(i%n-h)+down[j]*(Math.floor(i/n)-h))])
 })
 const index=new Map(tiles.map((t,i)=>[String(t),i])),cache=new Map()
 function turn(s,m){
  if(!cache.has(m)){
   const [f,w,q,inner]=m,a=axes(f).out
   cache.set(m,tiles.map(t=>{
    const depth=h-dot(t[1],a)
    if(inner?depth!==w-1:depth>=w)return index.get(String(t))
    for(let j=q;j<4;j++)t=t.map(p=>spin(p,a))
    return index.get(String(t))
   }))
  }
  return cache.get(m).map(i=>s[i]).join('')
 }
 const move=(inner=false)=>[pick(faces),inner?h:1+Math.floor(rand()*h),pick([1,2,3]),inner]
 const inv=([f,w,q,i])=>[f,w,4-q,i]
 const solved=[...faces].map(c=>c.repeat(k)).join('')
 for(const kind of ['people','slice','commutator','between','red-orange','white-yellow','mirror']){
 let correct=0,wrong=0
 const trials=kind==='people'?1500:100
 for(let i=0;i<trials;i++){
 const s=Array.from({length:35},()=>move()).reduce(turn,solved)
 const a=move(), b=move(),c=move(true),d=move(true)
 const path=kind==='slice'?[a,c]:kind==='commutator'?[a,c,d,inv(c),inv(d)]:i%4===0?[a]:i%4===1?[a,b,inv(a)]:i%4===2?[move(),a,b,inv(a)]:Array.from({length:1+i%6},()=>move())
 let target=path.reduce(turn,s)
 const live=new OwnTurns(s)
 let at=0
 function view(f){
 const j=faces.indexOf(f)*k
 let g=[...target.slice(j,j+k)]
 if(kind==='mirror')g=g.map((_,t)=>g[t+n-1-2*(t%n)])
 const swap=kind==='red-orange'?'RL':kind==='white-yellow'?'UD':''
 return g.map(x=>swap.includes(x)?swap[1-swap.indexOf(x)]:x)
 }
 for(const f of 'UFRLBD'){
 if(kind==='between'&&f==='R')target=turn(target,[pick('RL'),1,1,false])
 for(let t=0;t<2;t++)live.observe(at+=100,[rotate(view(f),pick([0,1,2,3]))])
 }
 const pair=[view('U'),view('F')]
 for(let t=0;t<2;t++)live.observe(at+=100,pair,false,pair)
 let result
 do result=live.ask();while(live.busy)
 if(result?.own) result.own.state===target?correct++:wrong++
 }
 console.log({n,kind,trials,correct,wrong,undecided:trials-correct-wrong})
 if(kind==='people'&&wrong)process.exitCode=1
 }
}
