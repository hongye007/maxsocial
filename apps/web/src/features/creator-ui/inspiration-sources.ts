import type { InspirationItemRecord } from '../../lib/api/client';

export function inspirationSources(item:InspirationItemRecord){
 const urls=[...new Set([item.sourceUrl,...(item.content.match(/https?:\/\/[^\s<>"，。；）)]+/g)??[])].filter((url):url is string=>!!url))].filter(url=>{try{return ['http:','https:'].includes(new URL(url).protocol);}catch{return false;}});
 return urls.length?urls.map(url=>({url,title:new URL(url).hostname+new URL(url).pathname,content:url===item.sourceUrl?item.content:''})):[{url:null,title:item.title,content:item.content}];
}
