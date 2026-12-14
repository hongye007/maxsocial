import {TrendRadarPage} from '../../src/features/trend-radar/trend-radar-page';
import {AppShell} from '../../src/ui/patterns';
export default async function Page({searchParams}:{searchParams:Promise<{new?:string|string[]}>}){const params=await searchParams;return <AppShell activeHref="/discovery"><TrendRadarPage openNew={params.new==='1'}/></AppShell>;}
