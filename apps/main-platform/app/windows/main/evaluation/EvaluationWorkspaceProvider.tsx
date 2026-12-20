import {
  createContext,
  useState,
  useContext,
  useEffect,
  type ReactNode,
} from "react";
import type { MainNavKey } from "../MainWindow";
import { EvaluationRunWorkspace } from "./EvaluationRunWorkspace";
import { EvaluationReportWorkspace } from "./EvaluationReportWorkspace";
import { AnatomyGraph } from "../anatomy/AnatomyGraph";
import { OverviewDashboard } from "../overview/OverviewDashboard";
export type Clip = {
  name: string;
  id: string;
  source: string;
  frame_count: number;
  fps: number;
  duration_seconds: number;
  relative_path: string;
  width: number;
  height: number;
};
type Experiment = {
  checkpoint_epoch: number;
  shanghaitech_hr?: {
    frame_level_micro_auc: number;
    frame_count: number;
    clip_count: number;
  };
  score_histogram: { edges: number[]; normal: number[]; abnormal: number[] };
  frame_level_micro_auc: number;
  frame_count: number;
  clip_count: number;
  model_parameters: number;
  training_seed: number;
  training_history: { epoch: number; loss: number }[];
  roc: { fpr: number[]; tpr: number[] };
  example_timeline: {
    clip: string;
    frame_scores: number[];
    anomaly_mask: number[];
  };
};
type Status = {
  checkpoint_name?: string;
  official_auc?: number;
  model_id?: string;
  device: string;
  checkpoint_ready: boolean;
  calibration?: { threshold: number; frames: number; clips: string[] };
  evaluation?: Experiment;
};
export type Log = {
  kind: string;
  time: number;
  seq: number;
  message: string;
  progress: number;
};
export type Result = {
  reference?: {
    abnormal: number;
    covered: number;
    peak: number | null;
    hits: number;
    mask: number[];
  } | null;
  model_id: string;
  video_url: string;
  clip: Clip;
  first_frame: number;
  stop_frame: number;
  fps: number;
  frame_scores: (number | null)[];
  intervals: number[][];
  threshold: number | null;
  verdict: string;
  scored_frame_count: number;
  frames_processed: number;
  people_tracked: number;
  track_windows: Record<string, number>;
};
type Job = {
  id: string;
  status: string;
  events: Log[];
  progress: number;
  message: string;
  result?: Result;
};
type Navigate = (page: MainNavKey) => void;
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const r = await fetch("/api/" + path, options);
  const body = await r.json();
  if (!r.ok)
    throw Error(
      typeof body.detail === "string"
        ? body.detail
        : body.error || "请求失败，请检查服务和时间区间",
    );
  return body;
}
function useModel(navigate: Navigate) {
  const [clips, list] = useState<Clip[]>([]),
    [clip, select] = useState<Clip>(),
    [start, setStart] = useState(0),
    [end, setEnd] = useState(0);
  const [status, set] = useState<Status>(),
    [job, update] = useState<Job>(),
    [error, warn] = useState(""),
    [pending, wait] = useState(false);
  function choose(item: Clip) {
    select(item);
    setStart(0);
    setEnd(item.duration_seconds);
    update(undefined);
    warn("");
  }
  async function refresh() {
    try {
      warn("");
      const [s, c] = await Promise.all([
        request<Status>("status"),
        request<{ clips: Clip[] }>("clips"),
      ]);
      set(s);
      list(c.clips);
      if (!clip && c.clips.length) choose(c.clips[0]);
    } catch (err) {
      warn(String(err));
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const active = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (!active || !job) return;
    let disposed = false;
    const t = setTimeout(
      () =>
        request<Job>("jobs/" + job.id)
          .then((j) => {
            if (!disposed) {
              update(j);
              warn("");
            }
          })
          .catch((err) => {
            if (!disposed) {
              warn(String(err));
              update({ ...job, status: "disconnected" });
            }
          }),
      600,
    );
    return () => {
      disposed = true;
      clearTimeout(t);
    };
  }, [job, active]);
  async function send(f: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await f();
    } catch (err) {
      warn(String(err));
    } finally {
      wait(false);
    }
  }
  function upload(file: File) {
    return send(async () => {
      const c = await request<Clip>(
        "clips?name=" + encodeURIComponent(file.name),
        { method: "POST", body: file },
      );
      list([c, ...clips]);
      choose(c);
    });
  }
  function run() {
    return send(async () => {
      if (!clip) return;
      const j = await request<Job>("jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clip_id: clip.id,
          start_ms: Math.round(start * 1000),
          end_ms: end === clip.duration_seconds ? null : Math.round(end * 1000),
        }),
      });
      update(j);
    });
  }
  function cancel() {
    return send(async () => {
      if (job)
        update(
          await request<Job>("jobs/" + job.id + "/cancel", { method: "POST" }),
        );
    });
  }
  return {
    navigate,
    clips,
    clip,
    choose,
    start,
    end,
    setStart,
    setEnd,
    status,
    job,
    error,
    pending,
    active,
    run,
    upload,
    cancel,
    refresh,
    reset: () => update(undefined),
    resume: () => job && update({ ...job, status: "running" }),
  };
}
const Context = createContext<ReturnType<typeof useModel> | null>(null);
export function useEvaluationWorkspace() {
  return useContext(Context)!;
}
export function EvaluationWorkspaceProvider({
  children,
  navigate,
}: {
  children: ReactNode;
  navigate: Navigate;
}) {
  const state = useModel(navigate);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
export function Workspace({ page }: { page: MainNavKey }) {
  const { error, refresh } = useEvaluationWorkspace();
  return (
    <>
      {error && (
        <button className="local-error" role="alert" onClick={refresh}>
          {error} · 刷新
        </button>
      )}
      {page === "run" ? (
        <EvaluationRunWorkspace />
      ) : page === "report" ? (
        <EvaluationReportWorkspace />
      ) : page === "dashboard" ? (
        <OverviewDashboard />
      ) : (
        <AnatomyGraph />
      )}
    </>
  );
}
