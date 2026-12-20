

export type LoadingTipPhase =
  | "boot"
  | "error"
  | "idle"
  | "judging"
  | "preflight"
  | "reporting"
  | "running";

export type LoadingTipCategory = "knowledge" | "stage_r4" | "status" | "tip";

export type LoadingTipMode = "live" | "timeline";

export interface LoadingTip {
  category: LoadingTipCategory;
  id: string;
  phase: LoadingTipPhase;
  text: string;
}

export function getLoadingTips(phase:LoadingTipPhase):LoadingTip[]{
return ["本地视频检测工作台","连续 24 帧骨架组成一个模型输入窗口","在模型剖析中查看时空图与似然计算"].map((text,i)=>({text,id:String(i),category:"tip",phase}))}