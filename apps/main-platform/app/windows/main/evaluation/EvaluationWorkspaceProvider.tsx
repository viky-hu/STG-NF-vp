import {
  createContext,
  useState,
  useContext,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import type { MainNavKey } from "../MainWindow";
import { EvaluationRunWorkspace } from "./EvaluationRunWorkspace";
import { EvaluationReportWorkspace } from "./EvaluationReportWorkspace";
import { AnatomyGraph } from "../anatomy/AnatomyGraph";
import { OverviewDashboard } from "../overview/OverviewDashboard";
export type Clip = {
  source_fps?: number | null;
  effective_fps?: number | null;
  fps_action?: string | null;
  fps_warning?: string | null;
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
  stitched_merges?: number;
  fps_info?: Pick<Clip, "fps" | "source_fps" | "effective_fps" | "fps_action" | "fps_warning">;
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
type ClipList = { clips: Clip[] };

let prefetchedClips:
  | { response: Promise<ClipList>; expiresAt: number }
  | undefined;

function loadClips(refresh: boolean) {
  if (!refresh && prefetchedClips && Date.now() < prefetchedClips.expiresAt)
    return prefetchedClips.response;

  const response = request<ClipList>(refresh ? "clips?refresh=1" : "clips");
  const entry = { response, expiresAt: Infinity };
  prefetchedClips = entry;
  void response.then(
    () => {
      entry.expiresAt = Date.now() + 10_000;
    },
    () => {
      if (prefetchedClips === entry) prefetchedClips = undefined;
    },
  );
  return response;
}

export function prefetchClips() {
  void loadClips(false);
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
  const selectedClip = useRef<Clip | undefined>(undefined);
  const currentLoad = useRef<{
    controller: AbortController;
    imports: Clip[];
  } | null>(null);

  const selectClip = useCallback((item: Clip) => {
    selectedClip.current = item;
    select(item);
    setStart(0);
    setEnd(item.duration_seconds);
    update(undefined);
  }, []);

  function choose(item: Clip) {
    selectClip(item);
    warn("");
  }

  const load = useCallback(
    (refresh: boolean) => {
      currentLoad.current?.controller.abort();
      const controller = new AbortController();
      const imports: Clip[] = [];
      currentLoad.current = { controller, imports };
      const { signal } = controller;
      warn("");

      const reportError = (err: unknown) => {
        if (!signal.aborted) warn(String(err));
      };

      void loadClips(refresh).then(({ clips: items }) => {
        if (signal.aborted) return;
        // Keep uploads completed after this list request started.
        const next = [
          ...imports,
          ...items.filter(
            (item) => !imports.some((added) => added.id === item.id),
          ),
        ];
        list(next);
        if (!selectedClip.current && next[0]) selectClip(next[0]);
      }, reportError);

      void request<Status>(refresh ? "status?refresh=1" : "status", {
        signal,
      }).then((value) => {
        if (!signal.aborted) set(value);
      }, reportError);
    },
    [selectClip],
  );

  useEffect(() => {
    load(false);
    return () => currentLoad.current?.controller.abort();
  }, [load]);

  function refresh() {
    load(true);
  }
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
      prefetchedClips = undefined;
      currentLoad.current?.imports.unshift(c);
      list((items) => [c, ...items.filter((item) => item.id !== c.id)]);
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
