'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useLayoutEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';

export type FilterOption={value:string;label:string};

/** Compact single-choice filter with a scrollable, keyboard-accessible list. */
export function FilterSelect({label,value,options,onChange,searchLabel,emptyLabel,className,searchable=false}:{
 label:string;value:string;options:FilterOption[];onChange:(value:string)=>void;
 searchLabel:string;emptyLabel:string;className?:string;searchable?:boolean;
}){
 const id=useId(),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null);
 const[open,setOpen]=useState(false),[query,setQuery]=useState(''),[position,setPosition]=useState({top:0,left:0,width:0});
 const shown=options.filter(option=>option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 const selected=options.find(option=>option.value===value);
 function close(){setOpen(false);setQuery('');}
 function choose(next:string){onChange(next);close();trigger.current?.focus();}
 useLayoutEffect(()=>{
  if(!open)return;
  const button=trigger.current!;const rect=button.getBoundingClientRect();
  const gap=Number.parseFloat(getComputedStyle(menu.current!).paddingLeft)*2;
  const width=Math.min(Math.max(rect.width,menu.current!.getBoundingClientRect().width),window.innerWidth-gap*2);
  setPosition({top:rect.bottom,left:Math.max(gap,Math.min(rect.left,window.innerWidth-width-gap)),width});
  const frame=requestAnimationFrame(()=>{if(search.current)search.current.focus();else (menu.current?.querySelector('[aria-selected="true"]') as HTMLElement|null)?.focus();});
  const outside=(event:PointerEvent)=>{if(!button.contains(event.target as Node)&&!menu.current?.contains(event.target as Node))close();};
  const scroll=(event:Event)=>{if(!menu.current?.contains(event.target as Node))close();};
  document.addEventListener('pointerdown',outside);window.addEventListener('resize',close);window.addEventListener('scroll',scroll,true);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('pointerdown',outside);window.removeEventListener('resize',close);window.removeEventListener('scroll',scroll,true);};
 },[open]);
 return <div className={cn('ms-filter-select',className)}>
  <button ref={trigger} type="button" className="ms-filter-select__trigger" aria-label={label+'：'+(selected?.label??'')} aria-haspopup="listbox" aria-controls={open?id:undefined} aria-expanded={open}
   onClick={()=>open?close():setOpen(true)} onKeyDown={event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);}}}>
   <span className="ms-filter-select__label">{label}</span><span className="ms-filter-select__value">{selected?.label??value}</span><ChevronDown aria-hidden="true"/>
  </button>
  {open&&createPortal(<div ref={menu} className="ms-filter-select__popover" style={{top:position.top,left:position.left,width:position.width,maxHeight:`min(var(--filter-menu-max-height), calc(100dvh - ${position.top}px - var(--space-3)))`}} onKeyDown={event=>{
   if(event.key==='Escape'){event.preventDefault();close();trigger.current?.focus();}
   if(event.key==='Tab'){close();trigger.current?.focus();}
   const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')??[]),index=buttons.indexOf(document.activeElement as HTMLButtonElement);
   if((['ArrowDown','ArrowUp'].includes(event.key)||index>=0&&['Home','End'].includes(event.key))&&buttons.length){event.preventDefault();
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowDown'?(index+1)%buttons.length:index<0?buttons.length-1:(index-1+buttons.length)%buttons.length]?.focus();
   }
  }}>
   {searchable&&<label className="ms-filter-select__search"><Search aria-hidden="true"/><input ref={search} type="search" aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={event=>setQuery(event.target.value)}/></label>}
   <div id={id} role="listbox" aria-label={label} className="ms-filter-select__options">
    {shown.map(option=><button key={option.value} type="button" role="option" aria-selected={value===option.value} onClick={()=>choose(option.value)}><span>{option.label}</span>{value===option.value&&<Check aria-hidden="true"/>}</button>)}
    {!shown.length&&<p role="status">{emptyLabel}</p>}
   </div>
  </div>,document.body)}
 </div>;
}
