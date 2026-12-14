export type ProjectListRowModel = {
  id: string;
  updatedAt: string;
  archivedAt?: string | null;
};

export function projectListTimestamp(row: ProjectListRowModel, archived: boolean) {
  return archived ? row.archivedAt ?? row.updatedAt : row.updatedAt;
}

export function sortProjectListRows<T extends ProjectListRowModel>(rows:T[],pinnedIds:string[],group:string):T[]{
  const pinned=new Map(pinnedIds.map((id,index)=>[id,index]));
  return [...rows].sort((left,right)=>{
    if(group!=='archived'){
      const leftPin=pinned.get(left.id),rightPin=pinned.get(right.id);
      if(leftPin!==undefined||rightPin!==undefined){
        if(leftPin===undefined)return 1;
        if(rightPin===undefined)return -1;
        return leftPin-rightPin;
      }
    }
    return Date.parse(projectListTimestamp(right, group === 'archived'))
      - Date.parse(projectListTimestamp(left, group === 'archived'));
  });
}

export function formatProjectListTime(value:string,locale:string,now=new Date()):string{
  const date=new Date(value);
  const time=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hour12:false}).format(date);
  const startOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const startOfDate=new Date(date.getFullYear(),date.getMonth(),date.getDate());
  const dayDifference=Math.round((startOfToday.getTime()-startOfDate.getTime())/86_400_000);
  if(dayDifference===0)return time;
  if(dayDifference===1)return locale==='zh-CN'?`昨天 ${time}`:`Yesterday ${time}`;
  const options:Intl.DateTimeFormatOptions=date.getFullYear()===now.getFullYear()
    ?{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}
    :{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false};
  return new Intl.DateTimeFormat(locale,options).format(date);
}
