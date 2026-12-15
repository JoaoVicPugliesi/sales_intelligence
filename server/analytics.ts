export type Report = {
 user:number; day:string; status:string; version:number;
 data:Record<string,number>; reason:string|null;
 diary?:Partial<Record<'summary'|'objections'|'nextSteps',string>>;
 submittedAt?:string|null; updatedAt?:string|null;
};
export type Goal = {user:number;metric:string;target:number};
type Person = {active?:boolean;id:number;name:string};

export function calculate(
 days: Array<{day:string;working:boolean}>,
 asOf: string,
 reports: Report[],
 goals: Goal[],
 people: Person[],
) {
 const submitted = reports.filter(r=>r.status==='submitted'||r.status==='resubmitted').sort((a,b)=>a.day.localeCompare(b.day));
 const totalsFor = (rows: Report[]) => {
  const totals: Record<string,number> = {};
  const negotiationByPerson = new Map<number,number>();
  for (const row of rows) {
   for (const [id,value] of Object.entries(row.data)) {
    if (id==='negotiations') negotiationByPerson.set(row.user,value);
    else totals[id]=(totals[id]??0)+value;
   }
  }
  if (negotiationByPerson.size) totals.negotiations=[...negotiationByPerson.values()].reduce((a,b)=>a+b,0);
  return totals;
 };
 const totals=totalsFor(submitted);
 const workingDays=days.filter(d=>d.working).length;
 const elapsed=days.filter(d=>d.working&&d.day<=asOf).length;
 const remainingDays=workingDays-elapsed;
 const ranking=people.map(person=>{
  const rows=submitted.filter(r=>r.user===person.id);
  const totals=totalsFor(rows);
  const target=goals.find(g=>g.user===person.id&&g.metric==='sales')?.target??null;
  const missing=person.active===false?0:days.filter(d=>d.day<asOf&&d.working&&!rows.some(r=>r.day===d.day)).length;
  return {...person,totals,target,missing};
 }).sort((a,b)=>(b.totals.sales??-1)-(a.totals.sales??-1));
 const targets=ranking.flatMap(r=>r.target===null?[]:[r.target]);
 const target=targets.length===ranking.length&&targets.length?targets.reduce((a,b)=>a+b,0):null;
 const expected=target===null?null:target*elapsed/workingDays;
 const sales=totals.sales??null;
 const remaining=target===null||sales===null?null:Math.max(0,target-sales);
 const projection=sales===null||elapsed===0?null:sales/elapsed*workingDays;
 const dailyRequired=remaining===null||remainingDays===0?null:remaining/remainingDays;
 const dailySales = new Map<string,number>();
 for (const report of submitted) {
  const amount=report.data.sales;
  if (amount!==undefined) dailySales.set(report.day,(dailySales.get(report.day)??0)+amount);
 }
 let cumulative=0;
 let worked=0;
 let reportedSales=false;
 const series=days.map(({day,working})=>{
  if(working) worked++;
  if(dailySales.has(day)) reportedSales=true;
  cumulative+=dailySales.get(day)??0;
  return {day,actual:day<=asOf&&reportedSales?cumulative:null,planned:target===null?null:target*worked/workingDays};
 });
 return {totals,ranking,target,series,workingDays,elapsed,expected,remaining,projection,dailyRequired,
  missing:ranking.reduce((a,r)=>a+r.missing,0)};
}

