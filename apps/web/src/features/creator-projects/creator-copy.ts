'use client';
import {useI18n} from '../../lib/i18n/i18n-provider';
const en:Record<string,string>={
'成品审阅':'Review outputs','返回对话':'Back to conversation','成品将在制作完成后显示。':'Outputs will appear here after production.',
'文件、来源与质检':'Files, sources and quality checks','成品图片':'Finished images','正在加载图片…':'Loading image…',
'图片读取失败':'Could not load the image','重试':'Retry','第 {page} 页':'Page {page}','轮播翻页':'Carousel navigation',
'上一页':'Previous page','下一页':'Next page','下载本页':'Download page','轮播页面':'Carousel pages','配文':'Caption',
'已复制':'Copied','复制':'Copy','复制失败，可选中文本复制。':'Could not copy. Select the text to copy it.',
'配文读取失败':'Could not load the caption','正在加载配文…':'Loading caption…','此版本没有配文。':'This version has no caption.',

'自由视频 · 每张图片 3 秒，无声竖屏 MP4。':'Free video · three seconds per image, silent portrait MP4.',
'图文 · 竖版图片与独立配文。':'Image post · portrait images with separate copy.',
'生产素材（PNG 或 JPEG）':'Production images (PNG or JPEG)',
'选择 2–6 张图片，按文件列表顺序播放。':'Choose 2–6 images in playback order.',
'选择 4–6 张图片，按文件列表顺序出图。':'Choose 4–6 images in output order.',
'选择 1 张图片。':'Choose one image.',
'每张最多 20 MB，较大的图片会压缩为白底 JPEG。':'Up to 20 MB per image. Larger images are compressed as JPEGs with a white background.',
'成品配文或脚本':'Final copy or script',
'张素材已锁定':'images pinned',
'自由创作流程已保存到 Brief。自动生产尚待接入。':'Free Creation workflow saved to the Brief. Automated production requires a connected executor.',
'图文模板已保存到 Brief。图文生产执行器尚待接入。':'Image template saved to the Brief. Image production requires a connected executor.',
'项目文件与精确审批':'Project files & exact review','搜索项目文件':'Search project files','生产完成并验证上传后，结构化文件将显示在这里。':'Structured files appear after production and verified upload.','当前版本已批准':'Current version approved','历史批准，不适用于当前候选':'Historical approval; not valid for the current candidate','待审阅':'Awaiting review','预览此版本':'Preview version','下载此版本':'Download version','批准此确切版本':'Approve exact version','来源、任务与审批历史':'Sources, task & review history','文件版本预览':'File version preview','项目成片预览':'Final video preview','关闭预览':'Close preview','可信配方生产':'Trusted recipe production','已授权工程':'Authorized project','选择 Runtime 已检查的工程':'Choose a Runtime-checked project','检查生产计划':'Check production plan','确认本次内部渲染授权':'Authorize internal render','启动真实内部生产':'Start internal production','取消任务':'Cancel task','恢复产物交付':'Recover output delivery','运行与进度事件':'Runs & progress events','请先选择固定配方并确认新的 Brief 版本。':'Choose a pinned recipe and confirm the new Brief first.','需要本机 Runtime 在授权目录完成工程准备检查。此页面不接收任意本机路径。':'The local Runtime must check the authorized project first. Arbitrary filesystem paths are not accepted.',
'创作主题':'Topic','创作目标':'Objective','目标受众':'Audience','核心观点':'Core argument','内容角度':'Angle','Brief 待确认':'Brief awaiting confirmation','已确认，可准备生产':'Confirmed, ready to plan production','生产任务处理中，请查看任务状态':'Production in progress; check task status','产物已入库，待精确版本审阅':'Outputs stored; exact-version review pending','确切成品版本已批准；尚未发布':'Exact version approved; not published','保存为新版本':'Save new version','确认当前 Brief':'Confirm current Brief','选择 GitHub V2 固定配方':'Pin GitHub V2 recipe','刷新项目':'Refresh project','创建作品':'Create project','Brief 版本历史':'Brief version history','创作 Brief':'Content Brief','有未保存修改，请先保存新版本，再确认。':'Unsaved changes. Save a new version before confirming.',
};
export function useCreatorCopy(){const{locale}=useI18n();return (text:string)=>locale==='en-US'?(en[text]??text):text;}
