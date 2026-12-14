'use client';
import {createContext,useContext} from 'react';
import {type Locale} from '../i18n';
export type InterfaceMessages=Record<string,readonly string[]>;
const Context=createContext({locale:'zh-CN' as Locale,setLocale:(_locale:Locale)=>{void _locale;},text:(text:string)=>text});
export function useDisplayLocale(){return useContext(Context);}
export function InterfaceText({text}:{text:string}){const locale=useDisplayLocale();return <>{locale.text(text)}</>;}
