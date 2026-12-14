'use client';
import {InterfaceText,useDisplayLocale} from './display-locale';
import {Badge} from '../../ui/primitives/badge';
import {useEnvironment} from './environment-provider';
import {getStatus,type StatusDomain} from './environment-model';
function StatusBadge({domain,state,provenance='real'}:{domain:StatusDomain;state:string;provenance?:'real'|'demo'}){const{mode}=useEnvironment();const[label,tone]=getStatus(domain,state);return <Badge tone={tone as "neutral"|"info"|"success"|"warning"|"danger"} data-status-domain={domain} data-status-source={provenance}><InterfaceText text={label}/>{provenance==='demo'&&mode==='demo'?<InterfaceText text=" · Demo"/>:''}</Badge>;}
export function TaskStatus({state,provenance}:{state:string;provenance?:'real'|'demo'}){return <StatusBadge domain="task" state={state} provenance={provenance}/>;}
export function SaveIndicator({state,scope='server'}:{state:string;scope?:'server'|'memory'}){const{text:t}=useDisplayLocale();const{mode}=useEnvironment();const[label,tone]=getStatus('save',state);return <span role="status" className={`ms-save-indicator ms-save-indicator--${tone}`} title={scope==='memory'?t('当前编辑器草稿，尚未同步到服务器'):undefined}>{scope==='memory'&&mode==='demo'?<InterfaceText text="Demo ·"/>:''}<InterfaceText text={label}/>{scope==='memory'?<InterfaceText text="（草稿）"/>:''}</span>;}
