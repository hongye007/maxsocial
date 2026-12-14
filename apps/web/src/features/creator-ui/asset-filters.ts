export type AssetSourceOption={id:string;name:string};
export function assetMatches(source:string,text:string,selectedSource:string,query:string) {
 if(selectedSource!=='all'&&source!==selectedSource)return false;
 const normalize=(value:string)=>value.normalize('NFKC').toLocaleLowerCase();
 const haystack=normalize(text);
 return normalize(query).trim().split(/\s+/u).filter(Boolean).every(word=>haystack.includes(word));
}
