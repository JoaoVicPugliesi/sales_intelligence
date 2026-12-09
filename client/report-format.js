export const diaryFields = [
 ['summary','Resumo do dia'],
 ['objections','Dificuldades e objeções'],
 ['nextSteps','Pendências e próximos passos'],
];
export const statusLabels={draft:'Rascunho',submitted:'Enviado',correction:'Correção solicitada',resubmitted:'Reenviado'};
export const hasDiary=record=>diaryFields.some(([key])=>record?.diary?.[key]?.trim());
export const confirmed=record=>record.status==='submitted'||record.status==='resubmitted';
export const dateLabel=day=>day.split('-').reverse().join('/');
export const timestamp=value=>new Date(value).toLocaleString('pt-BR',{timeZone:'America/Fortaleza'});
export const number=value=>value==null?'—':value.toLocaleString('pt-BR',{maximumFractionDigits:1});
export const percent=(value,target)=>value==null||!(target>0)?'—':number(value/target*100)+'%';
