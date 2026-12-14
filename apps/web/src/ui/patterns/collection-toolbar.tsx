'use client';

import { Search, X } from 'lucide-react';
import { Button, FilterSelect, type FilterOption } from '../primitives';
import { useI18n } from '../../lib/i18n/i18n-provider';

export type CollectionFilterSelect={key:string;label:string;value:string;options:FilterOption[];onChange:(value:string)=>void;searchable?:boolean};
export type CollectionToolbarProps={
 query:string;onQuery:(value:string)=>void;placeholder:string;selects?:CollectionFilterSelect[];
 segments?:{label:string;value:string;options:FilterOption[];onChange:(value:string)=>void};
 count?:number;hasFilters:boolean;onReset:()=>void;
 label?:string;countLabel?:string;
};
export function CollectionToolbar({query,onQuery,placeholder,selects=[],segments,count,hasFilters,onReset,label,countLabel}:CollectionToolbarProps){
 const{t}=useI18n();
 return <div className="cw-asset-toolbar" role="search" aria-label={label??t('assets.filters.label')}>
  {segments&&<div className="cw-asset-toolbar__segments" role="group" aria-label={segments.label}>{segments.options.map(option=><button type="button" key={option.value} aria-pressed={segments.value===option.value} onClick={()=>segments.onChange(option.value)}>{option.label}</button>)}</div>}
  <div className="cw-asset-toolbar__fields">
   {selects.map(({key,searchable=key!=='sort',...select})=><FilterSelect key={key} {...select} className={`ms-filter-select--${key}`} searchable={searchable} searchLabel={t('assets.filters.findOption')} emptyLabel={t('assets.filters.noOptions')}/>)}
   <label className="cw-asset-toolbar__search"><Search aria-hidden="true"/><input type="search" aria-label={placeholder} placeholder={placeholder} value={query} maxLength={160} onChange={event=>onQuery(event.target.value)}/></label>
   {hasFilters&&<Button variant="ghost" size="sm" className="cw-asset-toolbar__reset" onClick={onReset}><X aria-hidden="true"/>{t('assets.filters.reset')}</Button>}
  </div>
  {count!==undefined&&<span className="cw-asset-toolbar__count" role="status">{countLabel??t('assets.filters.count').replace('{count}',String(count))}</span>}
 </div>;
}

