'use client';
import {InterfaceText,useDisplayLocale} from './display-locale';
import React,{useContext,useEffect,useState,type ReactNode} from 'react';
import {canPreview,environmentLabels,type ActualEnvironment,type PreviewMode} from './environment-model';
const Context=React.createContext({environment:'production' as ActualEnvironment,mode:'product' as PreviewMode,setMode:(_mode:PreviewMode)=>{void _mode;},previewAllowed:false});
export function EnvironmentProvider({environment,children,chrome=true}:{environment:ActualEnvironment;children:ReactNode;chrome?:boolean}){
 const allowed=canPreview(environment);const[mode,update]=useState<PreviewMode>(allowed?'demo':'product');
 useEffect(()=>{if(allowed){try{const value=sessionStorage.getItem(`maxsocial.visual-preview.${environment}`);if(value==='demo'||value==='product')update(value);}catch{/* Visual preference is optional, not business persistence. */}}},[allowed,environment]);
 function setMode(next:PreviewMode){if(!allowed)return;update(next);try{sessionStorage.setItem(`maxsocial.visual-preview.${environment}`,next);}catch{/* Keep in-memory preference. */}}
 return <Context.Provider value={{environment,mode,setMode,previewAllowed:allowed}}><div className={`ms-environment-root ${chrome&&environment!=='production'?'ms-environment-with-chrome':''}`} data-runtime-environment={environment} data-preview-mode={mode}>{chrome&&environment!=='production'?<div className="ms-environment-toolbar" data-environment-chrome><EnvironmentBanner/><EnvironmentSwitcher/></div>:null}{children}</div></Context.Provider>;
}
export function useEnvironment(){return useContext(Context);}
export function EnvironmentSwitcher(){
 const {text:localizeUi}=useDisplayLocale();const{mode,setMode,previewAllowed}=useEnvironment();if(!previewAllowed)return null;return <label className="ms-environment-switcher" data-environment-chrome><span><InterfaceText text="环境外观"/></span><select aria-label={localizeUi("环境预览模式")} value={mode} onChange={e=>setMode(e.target.value as PreviewMode)}><option value="demo"><InterfaceText text="Demo Preview"/></option><option value="product"><InterfaceText text="Production Preview"/></option></select></label>;}
function EnvironmentBanner(){const{environment,mode}=useEnvironment();if(environment==='production')return null;return <span className="ms-environment-banner" data-environment-chrome><span aria-hidden="true">◉</span><InterfaceText text={environmentLabels[environment]}/> · <InterfaceText text={mode==='demo'?'演示外观，数据与操作可能为模拟':'正式产品外观预览，真实环境未改变'}/>{environment==='staging'?' · 非生产数据':''}</span>;}
export function DeveloperOnly({children}:{children:ReactNode}){const{environment,mode}=useEnvironment();return canPreview(environment)&&mode==='demo'?<>{children}</>:null;}
