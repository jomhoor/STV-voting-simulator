import { generateElectorate } from "../src/sim/generate";
import type { GroupSpec, SimConfig } from "../src/sim/generate";
import { stv } from "../src/stv/stv";

const GROUPS: GroupSpec[] = [
  { id:"w",name:"Women",code:"W",candidates:30,minSeats:4,voterShare:0.5 },
  { id:"m",name:"Men",code:"M",candidates:30,minSeats:0,voterShare:0.4 },
  { id:"b",name:"Minority bloc",code:"B",candidates:12,minSeats:2,voterShare:0.1 },
];
const NO_FLOORS = GROUPS.map(g=>({...g,minSeats:0}));
const base=(seed:number,loy:number,depth:number):SimConfig=>({
  voters:100,seats:12,groups:GROUPS,blocLoyalty:loy,qualitySpread:0.5,rankingDepth:depth,seed});

const win=(cfg:SimConfig,ties:"f"|"o",seed=1234)=>{
  const e=generateElectorate(cfg);
  const r=stv(e.ballots,e.candidates,{nseats:cfg.seats,ties,groups:e.groups,seed}) as any;
  return {names:r.elected.map((i:number)=>e.candidates[i]), r, e};
};

console.log("CHECK 1 — are the 100 elections actually distinct?");
{
  const sets=new Set<string>();
  for(let s=1;s<=100;s++) sets.add(win(base(s,0.6,36),"o").names.slice().sort().join(","));
  console.log(`  distinct winner sets across 100 ballot seeds: ${sets.size}/100`);
}

console.log("\nCHECK 2 — does ties:'o' actually change engine behaviour, or is it ignored?");
{
  // Ordered-only must never report a resolution starting with f/b.
  const f=win(base(1,0.6,36),"f").r, o=win(base(1,0.6,36),"o").r;
  const kinds=(r:any)=>[...new Set(r.ties.map((t:any)=>t.resolution))].sort().join(",");
  console.log(`  resolutions with ties='f': ${kinds(f)}`);
  console.log(`  resolutions with ties='o': ${kinds(o)}`);
}

console.log("\nCHECK 3 — can f and o EVER disagree? (if never, the comparison is vacuous)");
{
  let found=0, tested=0;
  for(let s=1;s<=400 && found<3;s++){
    for(const depth of [3,4,5]){
      for(const loy of [0.0,0.3,0.9]){
        tested++;
        const cfg=base(s,loy,depth);
        const a=win(cfg,"f").names.slice().sort().join(",");
        const b=win(cfg,"o").names.slice().sort().join(",");
        if(a!==b){ found++; console.log(`  DISAGREE at seed=${s} depth=${depth} loyalty=${loy}`); }
      }
    }
  }
  console.log(`  configurations tested: ${tested}, disagreements found: ${found}`);
}

console.log("\nCHECK 4 — is 'f vs o identical' specific to loyalty 0.6?");
{
  for(const loy of [0.0,0.2,0.4,0.6,0.8,1.0]){
    let same=0;
    for(let s=1;s<=50;s++){
      const cfg=base(s,loy,36);
      if(win(cfg,"f").names.slice().sort().join(",")===win(cfg,"o").names.slice().sort().join(",")) same++;
    }
    console.log(`  loyalty ${loy.toFixed(1)}: identical winners ${same}/50`);
  }
}

console.log("\nCHECK 5 — experiment D validity: are the ballots identical with and without floors?");
{
  let identical=0;
  for(let s=1;s<=20;s++){
    const a=JSON.stringify(generateElectorate(base(s,0.6,36)).ballots);
    const b=JSON.stringify(generateElectorate({...base(s,0.6,36),groups:NO_FLOORS}).ballots);
    if(a===b) identical++;
  }
  console.log(`  identical ballot matrices: ${identical}/20  (must be 20/20 for D to be a fair comparison)`);
}

console.log("\nCHECK 6a — the f/o counterexample, in full");
{
  const cfg=base(34,0.2,36);
  const f=win(cfg,"f"), o=win(cfg,"o");
  console.log(`  seed 34, loyalty 0.2, depth 36`);
  console.log(`    only under f: ${f.names.filter((n:string)=>!o.names.includes(n)).join(", ")}`);
  console.log(`    only under o: ${o.names.filter((n:string)=>!f.names.includes(n)).join(", ")}`);
  for(const t of f.r.ties.filter((t:any)=>t.resolution==="f")){
    const row=f.r.counts[t.count-1];
    const ot=o.r.ties.find((x:any)=>x.count===t.count);
    console.log(`    count ${t.count} ${t.purpose}: tied at ${t.tied.map((c:number)=>row.votes[c].toFixed(4)).join(" / ")}`);
    console.log(`      f chose ${f.e.candidates[t.chosen]}; o chose ${ot?o.e.candidates[ot.chosen]:"?"}`);
  }
}

console.log("\nCHECK 6 — does removing floors actually change the count?");
{
  let changed=0;
  for(let s=1;s<=40;s++){
    const withF=win(base(s,0.9,36),"o").names.slice().sort().join(",");
    const noF=win({...base(s,0.9,36),groups:NO_FLOORS},"o").names.slice().sort().join(",");
    if(withF!==noF) changed++;
  }
  console.log(`  winners differ with vs without floors: ${changed}/40`);
}

console.log("\nCHECK 7 — is the 'draws never matter' claim also specific to loyalty 0.6?");
{
  for(const loy of [0.0,0.2,0.4,0.6,0.8,1.0]){
    let moved=0, comparisons=0, draws=0, inElection=0;
    for(let s=1;s<=40;s++){
      const cfg=base(s,loy,36);
      const b=win(cfg,"o");
      const d=b.r.ties.filter((t:any)=>t.resolution.endsWith("s"));
      draws+=d.length;
      inElection+=d.filter((t:any)=>t.purpose==="election").length;
      const ref=b.names.slice().sort().join(",");
      for(const alt of [7,99,2026]){
        comparisons++;
        if(win(cfg,"o",alt).names.slice().sort().join(",")!==ref) moved++;
      }
    }
    console.log(`  loyalty ${loy.toFixed(1)}: draws=${draws} decided-an-election=${inElection} seed-swaps-that-moved=${moved}/${comparisons}`);
  }
}
