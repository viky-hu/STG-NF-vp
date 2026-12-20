"use client";

import ReactECharts from "echarts-for-react";
import { Activity, ArrowRight, CheckCircle2, CircleAlert, Copy, Cpu, Database, Dices, Film, Layers3, Play, RefreshCw, TerminalSquare } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { MainLineSidebar, type MainLineSidebarItem } from "./windows/main/MainLineSidebar";

type PlatformStatus = {
  cuda_available: boolean;
  device: string;
  checkpoint_ready: boolean;
  checkpoint_name?: string | null;
  checkpoint_source?: "trained" | "official" | null;
  pose_clip_count: number;
  evaluation: Record<string, unknown> | null;
};
type Clip = { id: string; name: string; source: "video" | "frames"; frame_count: number; fps: number; duration_seconds: number; relative_path: string };
type Event = { seq: number; time: number; kind: string; message: string; progress: number };
type Job = { id: string; status: string; progress: number; message: string; error: string | null; events: Event[]; result: Record<string, unknown> | null };
type Evaluation = {
  frame_level_micro_auc?: number;
  dataset?: string;
  frame_count?: number;
  model_parameters?: number;
  clip_count?: number;
  recommended_alert_threshold?: number;
  training_history?: Array<{ epoch: number; loss: number }>;
  roc?: { fpr: number[]; tpr: number[] };
  score_histogram?: { edges: number[]; normal: number[]; abnormal: number[] };
  example_timeline?: { clip: string; frame_scores: number[]; anomaly_mask: number[] };
};

const NAV_ITEMS: MainLineSidebarItem[] = [
  { key: "overview", label: "总览", english: "算法结构" },
  { key: "demo", label: "视频异常演示", english: "姿态推理" },
  { key: "evaluation", label: "评测结果", english: "答辩看板" },
];
const FLOW_STEPS = ["姿态序列", "归一化", "Flow 01", "Flow 02", "Flow 03", "Flow 04", "Flow 05", "Flow 06", "Flow 07", "Flow 08", "log p(x)", "帧级平滑", "AUC"];

async function readJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const body = await response.json();
  if (!response.ok) throw new Error(body.detail ?? body.error ?? `HTTP ${response.status}`);
  return body as T;
}

function StatusPill({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={`status-pill ${active ? "is-ready" : "is-pending"}`}><i />{children}</span>;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Cpu }) {
  return <article className="metric-card"><div className="metric-symbol"><Icon size={17} /></div><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function TraceTerminal({ events }: { events: Event[] }) {
  const [query, setQuery] = useState("");
  const visibleEvents = useMemo(() => events.filter((event) => event.message.toLowerCase().includes(query.trim().toLowerCase())), [events, query]);
  const copyEvents = async () => navigator.clipboard?.writeText(visibleEvents.map((event) => `${new Date(event.time * 1000).toLocaleTimeString()} ${event.kind} ${event.message}`).join("\n"));
  return <section className="trace-terminal" aria-label="STG-NF 推理运行日志">
    <header><div><span className="eyebrow">INFERENCE TRACE</span><h3><TerminalSquare size={17} />Runner terminal</h3></div><button className="icon-button terminal-copy" type="button" onClick={() => void copyEvents()} aria-label="复制当前日志"><Copy size={14} /></button></header>
    <div className="terminal-toolbar"><input aria-label="筛选推理日志" placeholder="搜索事件" value={query} onChange={(event) => setQuery(event.target.value)} /><span>{visibleEvents.length} events</span></div>
    <div className="terminal-lines">{visibleEvents.map((event) => <div className="terminal-line" key={event.seq}><time>{new Date(event.time * 1000).toLocaleTimeString()}</time><b className={`event-${event.kind.toLowerCase()}`}>{event.kind}</b><span>{event.message}</span></div>)}</div>
  </section>;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState("overview");
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [selectedClip, setSelectedClip] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [apiError, setApiError] = useState("");
  const [thresholdPercentile, setThresholdPercentile] = useState(95);
  const evaluation = (status?.evaluation ?? null) as Evaluation | null;

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, nextClips] = await Promise.all([
        readJson<PlatformStatus>("/api/status"),
        readJson<{ clips: Clip[] }>("/api/clips"),
      ]);
      setStatus(nextStatus);
      setClips(nextClips.clips);
      setSelectedClip((current) => current || nextClips.clips[0]?.id || "");
      setApiError("");
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "本地推理服务暂不可用");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!job || job.status === "completed" || job.status === "failed") return;
    const timer = window.setInterval(() => {
      void readJson<Job>(`/api/jobs/${job.id}`).then(setJob).catch((error: Error) => setApiError(error.message));
    }, 700);
    return () => window.clearInterval(timer);
  }, [job]);

  const startJob = async (clipId = selectedClip) => {
    if (!clipId) return;
    setApiError("");
    setJob(null);
    try {
      setJob(await readJson<Job>("/api/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clip_id: clipId }) }));
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "推理任务启动失败");
    }
  };

  const selectRandomClip = () => {
    if (!clips.length) return;
    const candidates = clips.filter((clip) => clip.id !== selectedClip);
    const chosen = candidates[Math.floor(Math.random() * Math.max(candidates.length, 1))] ?? clips[0];
    setSelectedClip(chosen.id);
    setJob(null);
  };

  const scoreOption = useMemo(() => {
    const scores = (job?.result?.frame_scores as number[] | undefined) ?? [];
    if (!scores.length) return {};
    const sortedScores = [...scores].sort((left, right) => left - right);
    const line = sortedScores[Math.min(sortedScores.length - 1, Math.floor((thresholdPercentile / 100) * sortedScores.length))] ?? 0;
    return {
      animation: false,
      grid: { left: 40, right: 20, top: 16, bottom: 28 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", boundaryGap: false, data: scores.map((_, index) => index), axisLabel: { color: "#7b8290" }, axisLine: { lineStyle: { color: "#d8dae0" } } },
      yAxis: { type: "value", name: "NLL", nameTextStyle: { color: "#7b8290" }, axisLabel: { color: "#7b8290" }, splitLine: { lineStyle: { color: "#ececf0" } } },
      series: [{ type: "line", smooth: 0.18, showSymbol: false, data: scores, lineStyle: { width: 2, color: "#3152f4" }, areaStyle: { color: "rgba(49,82,244,.10)" }, markLine: { symbol: "none", lineStyle: { color: "#c23b42", type: "dashed" }, data: [{ yAxis: line, label: { formatter: "告警阈值" } }] } }],
    };
  }, [job?.result, thresholdPercentile]);

  const lossOption = useMemo(() => ({
    animation: false,
    grid: { left: 52, right: 18, top: 22, bottom: 34 },
    tooltip: { trigger: "axis" },
    xAxis: { type: "category", name: "Epoch", data: evaluation?.training_history?.map((item) => item.epoch) ?? [], axisLabel: { color: "#7b8290" }, axisLine: { lineStyle: { color: "#d8dae0" } } },
    yAxis: { type: "value", name: "NLL", axisLabel: { color: "#7b8290" }, splitLine: { lineStyle: { color: "#ececf0" } } },
    series: [{ type: "line", smooth: true, symbolSize: 7, data: evaluation?.training_history?.map((item) => item.loss) ?? [], lineStyle: { width: 2, color: "#3152f4" }, itemStyle: { color: "#3152f4" } }],
  }), [evaluation?.training_history]);

  const rocOption = useMemo(() => ({
    animation: false,
    grid: { left: 48, right: 18, top: 18, bottom: 36 },
    tooltip: { trigger: "axis" },
    xAxis: { type: "value", name: "FPR", min: 0, max: 1, axisLabel: { color: "#7b8290" }, splitLine: { show: false } },
    yAxis: { type: "value", name: "TPR", min: 0, max: 1, axisLabel: { color: "#7b8290" }, splitLine: { lineStyle: { color: "#ececf0" } } },
    series: [
      { type: "line", showSymbol: false, data: (evaluation?.roc?.fpr ?? []).map((fpr, index) => [fpr, evaluation?.roc?.tpr[index] ?? 0]), lineStyle: { width: 2, color: "#3152f4" } },
      { type: "line", showSymbol: false, data: [[0, 0], [1, 1]], lineStyle: { color: "#a5a9b2", type: "dashed" } },
    ],
  }), [evaluation?.roc]);

  const histogramOption = useMemo(() => {
    const histogram = evaluation?.score_histogram;
    const edges = histogram?.edges ?? [];
    const labels = edges.slice(0, -1).map((value) => Number(value).toFixed(1));
    const threshold = evaluation?.recommended_alert_threshold;
    const thresholdIndex = threshold === undefined ? -1 : edges.slice(0, -1).reduce((closest, value, index, values) => Math.abs(value - threshold) < Math.abs(values[closest] - threshold) ? index : closest, 0);
    return {
      animation: false,
      legend: { bottom: 0, textStyle: { color: "#6e7480" } },
      grid: { left: 50, right: 18, top: 16, bottom: 42 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", data: labels, axisLabel: { color: "#7b8290", interval: Math.max(1, Math.floor(edges.length / 8)) } },
      yAxis: { type: "value", name: "Frames", axisLabel: { color: "#7b8290" }, splitLine: { lineStyle: { color: "#ececf0" } } },
      series: [
        { name: "正常帧", type: "bar", data: histogram?.normal ?? [], itemStyle: { color: "rgba(49,82,244,.68)" }, markLine: thresholdIndex >= 0 ? { symbol: "none", lineStyle: { color: "#c23b42", type: "dashed" }, data: [{ xAxis: labels[thresholdIndex], label: { formatter: "正常帧 99% 阈值" } }] } : undefined },
        { name: "异常帧", type: "bar", data: histogram?.abnormal ?? [], itemStyle: { color: "rgba(194,59,66,.68)" } },
      ],
    };
  }, [evaluation?.score_histogram, evaluation?.recommended_alert_threshold]);

  const timelineOption = useMemo(() => {
    const timeline = evaluation?.example_timeline;
    const anomalyMask = timeline?.anomaly_mask ?? [];
    const abnormalRanges: Array<[number, number]> = [];
    let rangeStart: number | null = null;

    anomalyMask.forEach((isAbnormal, index) => {
      if (isAbnormal && rangeStart === null) rangeStart = index;
      if (!isAbnormal && rangeStart !== null) {
        abnormalRanges.push([rangeStart, index - 1]);
        rangeStart = null;
      }
    });
    if (rangeStart !== null) abnormalRanges.push([rangeStart, anomalyMask.length - 1]);

    return {
      animation: false,
      grid: { left: 52, right: 20, top: 18, bottom: 32 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "category", boundaryGap: false, data: timeline?.frame_scores.map((_, index) => index) ?? [], axisLabel: { color: "#7b8290" } },
      yAxis: { type: "value", name: "NLL", axisLabel: { color: "#7b8290" }, splitLine: { lineStyle: { color: "#ececf0" } } },
      series: [{
        type: "line",
        showSymbol: false,
        data: timeline?.frame_scores ?? [],
        lineStyle: { width: 1.8, color: "#3152f4" },
        markArea: { silent: true, itemStyle: { color: "rgba(194,59,66,.12)" }, data: abnormalRanges.map(([start, end]) => [{ xAxis: start }, { xAxis: end }]) },
      }],
    };
  }, [evaluation?.example_timeline]);

  const selected = clips.find((clip) => clip.id === selectedClip);
  const jobFinished = job?.status === "completed";
  const jobFailed = job?.status === "failed";

  return <main className="main-window" data-main-window-stage="settled">
    <aside className="platform-rail">
      <div className="rail-brand"><span className="brand-mark">NF</span><div><strong>STG-NF</strong><small>POSE ANOMALY LAB</small></div></div>
      <MainLineSidebar activeKey={activeTab} items={NAV_ITEMS} onSelect={(item) => setActiveTab(item.key)} itemGap={12} markerLength={21} maxShift={5} proximityRadius={130} />
      <div className="rail-footer"><span className="health-dot" /> LOCAL WORKSPACE <small>课程实验环境</small></div>
    </aside>

    <section className="main-content-region">
      <header className="workspace-header">
        <div><span className="eyebrow">深度学习 · 期末考核</span><h1>{activeTab === "overview" ? "人体姿态异常检测" : activeTab === "demo" ? "视频异常演示" : "模型训练与评测"}</h1><p>{activeTab === "overview" ? "STG-NF 官方实现复现与可解释推理工作台" : activeTab === "demo" ? "从数据集视频片段出发，观察检测、跟踪和概率评分" : "训练收敛、帧级 ROC 与分数分布"}</p></div>
        <div className="header-status"><StatusPill active={Boolean(status?.cuda_available)}>{status?.cuda_available ? status.device : "CUDA 检查中"}</StatusPill><button className="icon-button" type="button" onClick={() => void refresh()} aria-label="刷新状态"><RefreshCw size={16} /></button></div>
      </header>

      {apiError && <div className="error-banner" role="status"><CircleAlert size={16} />{apiError}</div>}

      {activeTab === "overview" && <div className="page-content overview-content">
        <section className="welcome-band"><div><span className="eyebrow">NORMALIZING FLOWS FOR HUMAN POSE ANOMALY DETECTION</span><h2>从 18 关节时序图，到逐帧异常分数</h2><p>沿用官方训练与评测路径，让关键变换、概率估计和时序评分在答辩中可见、可讲、可复现。</p></div><div className="welcome-index"><b>ICCV</b><span>2023</span></div></section>
        <div className="metric-grid">
          <Metric label="计算设备" value={status?.cuda_available ? "RTX 5060" : "待连接"} detail={status?.device ?? "正在探测 CUDA"} icon={Cpu} />
          <Metric label="数据集片段" value={String(status?.pose_clip_count ?? 0)} detail="本地 RGB 视频 / 帧序列" icon={Film} />
          <Metric label="STG-NF 检查点" value={status?.checkpoint_ready ? "READY" : "未就绪"} detail={status?.checkpoint_source === "trained" ? "本地训练最佳权重" : status?.checkpoint_source === "official" ? "官方 ShanghaiTech 预训练权重" : "训练或载入权重后启用推理"} icon={Database} />
          <Metric label="帧级 Micro AUC" value={evaluation?.frame_level_micro_auc ? `${(evaluation.frame_level_micro_auc * 100).toFixed(2)}%` : "—"} detail={evaluation?.dataset ?? "尚未生成评测报告"} icon={Activity} />
        </div>
        <section className="section-block algorithm-section"><header className="section-heading"><div><span className="eyebrow">MODEL DATA FLOW</span><h2>核心计算路径</h2></div><span className="protocol-label">K = 8 · L = 1 · R = 3.0 · τ = 24</span></header><div className="flow-track">{FLOW_STEPS.map((step, index) => <Fragment key={step}><div className={`flow-node ${step.startsWith("Flow") ? "is-flow" : index > 9 ? "is-score" : ""}`}><small>{String(index + 1).padStart(2, "0")}</small><b>{step}</b></div>{index < FLOW_STEPS.length - 1 && <ArrowRight className="flow-arrow" size={14} />}</Fragment>)}</div><div className="flow-caption"><span><i className="legend-dot is-data" />姿态时序输入</span><span><i className="legend-dot is-flow" />可逆 Flow step</span><span><i className="legend-dot is-score" />密度分数与评测</span></div></section>
        <div className="overview-lower"><section className="section-block protocol-card"><header><Layers3 size={17} /><h2>论文配置与官方实践</h2></header><dl><div><dt>输入张量</dt><dd>(B, 2, 24, 18)</dd></div><div><dt>训练滑窗步长</dt><dd>6 帧</dd></div><div><dt>优化器</dt><dd>Adamax · 5 × 10⁻⁴</dd></div><div><dt>学习率衰减</dt><dd>指数衰减 · 0.99</dd></div><div><dt>训练轮数</dt><dd>8 epochs</dd></div><div><dt>时序平滑</dt><dd>官方 σ = 1…6</dd></div></dl></section><section className="section-block project-trace"><header><span className="eyebrow">REPRODUCIBLE RUN</span><h2>本机运行入口</h2></header><code>uv run stgnf check-data</code><code>uv run stgnf train</code><code>uv run stgnf index-clips</code><p>推理工作台只展示本地模型发出的真实阶段事件，不执行浏览器传入的任意命令。</p></section></div>
      </div>}

      {activeTab === "demo" && <div className="page-content demo-content">
        <section className="section-block clip-picker"><header className="section-heading"><div><span className="eyebrow">SHANGHAITECH RGB CLIP LIBRARY</span><h2>选择一个数据集片段</h2></div><button className="secondary-button" type="button" onClick={selectRandomClip} disabled={!clips.length}><Dices size={15} />随机片段</button></header>
          {clips.length ? <div className="clip-grid">{clips.map((clip) => <button className={`clip-card ${selectedClip === clip.id ? "is-selected" : ""}`} key={clip.id} onClick={() => { setSelectedClip(clip.id); setJob(null); }} type="button"><span className="clip-icon"><Film size={18} /></span><span className="clip-name">{clip.name}</span><small>{clip.source === "video" ? "RGB 视频" : "RGB 帧序列"} · {clip.frame_count} 帧 · {clip.duration_seconds}s</small></button>)}</div> : <div className="empty-state"><Database size={23} /><div><strong>暂未发现 RGB 片段素材</strong><p>官方 STG-NF 包含姿态与逐帧 GT，不含 RGB。请将 ShanghaiTech 原视频或测试帧目录放入 <code>data/ShanghaiTech/videos/</code>，然后点右上角刷新。</p></div></div>}
          {selected && <div className="clip-selection"><div><small>SELECTED CLIP</small><strong>{selected.name}</strong><span>{selected.relative_path}</span></div><button className="primary-button" type="button" disabled={!status?.checkpoint_ready || job?.status === "running" || job?.status === "queued"} onClick={() => void startJob()}><Play size={15} />{job?.status === "running" ? "正在推理" : "运行姿态异常检测"}</button></div>}
        </section>
        {job && <div className="demo-layout"><section className="section-block inference-stage"><header><div><span className="eyebrow">YOLO11N-POSE → BYTETRACK → STG-NF</span><h2>{job.message}</h2></div><strong className="progress-number">{job.progress}%</strong></header><div className="progress-track"><span style={{ width: `${job.progress}%` }} /></div>{jobFinished && job.result ? <><video className="annotated-video" controls preload="metadata" src={`/api/jobs/${job.id}/video`} /><div className="result-meta"><span>跟踪人数 <b>{String(job.result.people_tracked)}</b></span><span>处理帧数 <b>{String(job.result.frames_processed)}</b></span><span>执行设备 <b>{String(job.result.device)}</b></span></div><div className="threshold-control"><label htmlFor="threshold">曲线告警阈值百分位</label><input id="threshold" type="range" min={70} max={99} value={thresholdPercentile} onChange={(event) => setThresholdPercentile(Number(event.target.value))} /><span>{thresholdPercentile}%</span><small>调整逐帧曲线的阈值线。标注视频采用任务默认的 95% 阈值</small></div><ReactECharts className="score-chart" option={scoreOption} style={{ height: 250 }} /></> : jobFailed ? <div className="error-banner" role="alert"><CircleAlert size={16} />{job.error ?? job.message}</div> : <div className="progress-placeholder"><Activity size={25} /><p>跟踪每位行人并计算连续 24 帧窗口密度</p><span>作业运行在独立 Python GPU 服务中</span></div>}</section><TraceTerminal events={job.events} /></div>}
        {!job && <section className="section-block demo-steps"><div><span className="step-index">01</span><strong>YOLO 姿态估计</strong><small>COCO-17 → OpenPose-18</small></div><ArrowRight size={16} /><div><span className="step-index">02</span><strong>ByteTrack 连续轨迹</strong><small>保持人物 ID 和时间顺序</small></div><ArrowRight size={16} /><div><span className="step-index">03</span><strong>STG-NF 密度评分</strong><small>窗口 NLL 映射到帧中心</small></div><ArrowRight size={16} /><div><span className="step-index">04</span><strong>渲染可视化结果</strong><small>骨架、分数和告警区间</small></div></section>}
      </div>}

      {activeTab === "evaluation" && <div className="page-content evaluation-content">
        <section className="section-block evaluation-summary"><div><span className="eyebrow">OFFICIAL FRAME-LEVEL EVALUATION</span><h2>ShanghaiTech</h2><p>官方 pose JSON · 官方逐帧真值 · 官方人数聚合与时序平滑</p></div><div className="auc-figure"><strong>{evaluation?.frame_level_micro_auc ? `${(evaluation.frame_level_micro_auc * 100).toFixed(2)}` : "—"}</strong><span>MICRO AUC %</span></div><div className="summary-detail"><span>评测帧数 <b>{evaluation?.frame_count?.toLocaleString() ?? "—"}</b></span><span>参数量 <b>{evaluation?.model_parameters?.toLocaleString() ?? "—"}</b></span><span>状态 <b>{evaluation ? "已生成" : "待评测"}</b></span></div></section>
        {evaluation ? <><div className="chart-grid"><section className="section-block chart-panel"><header><span className="eyebrow">OPTIMIZATION</span><h3>训练损失</h3></header><ReactECharts option={lossOption} style={{ height: 250 }} /></section><section className="section-block chart-panel"><header><span className="eyebrow">FRAME-LEVEL MICRO</span><h3>ROC 曲线</h3></header><ReactECharts option={rocOption} style={{ height: 250 }} /></section><section className="section-block chart-panel chart-wide"><header><span className="eyebrow">SCORE DISTRIBUTION</span><h3>正常与异常帧分数</h3></header><ReactECharts option={histogramOption} style={{ height: 280 }} /></section><section className="section-block chart-panel chart-wide"><header><span className="eyebrow">CASE TIMELINE · {evaluation.example_timeline?.clip ?? ""}</span><h3>代表性视频逐帧异常分数</h3></header><ReactECharts option={timelineOption} style={{ height: 280 }} /></section></div><div className="figure-export"><CheckCircle2 size={15} />300 DPI 图表已写入 <code>outputs/report_assets/</code> · {evaluation.clip_count ?? 0} 个测试片段</div></> : <div className="empty-state evaluation-empty"><CircleAlert size={22} /><div><strong>尚无有效评测报告</strong><p>检查官方 pose 数据后运行 <code>uv run stgnf train</code>，评测页会读取真实训练和 AUC 结果。首次验证可运行官方 ShanghaiTech 检查点评测。</p><span>基线参考约 85.9% · 复现偏差先检查预处理与官方评分管线</span></div></div>}
      </div>}
      <footer className="workspace-footer"><span>STG-NF-VP · ICCV 2023 官方实现复现</span><span>LOCAL ONLY <i className="health-dot" /></span></footer>
    </section>
  </main>;
}
