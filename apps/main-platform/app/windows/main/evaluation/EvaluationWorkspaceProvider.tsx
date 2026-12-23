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
export type HistoryMetadata = {
  id: string;
  created_at: number;
  pinned: boolean;
  note: string;
  pipeline: string;
  verdict: string;
  has_alert: boolean;
  alert_count: number;
  alert_frame_count: number;
  peak_score: number | null;
  peak_frame_index: number | null;
  mean_score: number | null;
  p95_score: number | null;
  min_score: number | null;
  coverage_ratio: number;
  video_exists: boolean;
  video_size_bytes: number;
  thumb_size_bytes: number;
  curve_size_bytes: number;
  total_size_bytes: number;
  thumb_url: string | null;
  export_url: string;
  sparkline: (number | null)[];
};
export type HistorySummary = HistoryMetadata & {
  clip_name: string;
  clip_id: string;
  start_sec: number;
  end_sec: number;
  threshold: number | null;
  video_url: string | null;
  intervals: number[][];
};
export type HistoryStorageStats = {
  report_count: number;
  video_count: number;
  pinned_count: number;
  alert_count: number;
  legacy_count: number;
  total_bytes: number;
  video_bytes: number;
  curve_bytes: number;
  thumb_bytes: number;
  db_bytes: number;
  json_bytes: number;
};
export type HistoryReportDetail = Result & { history: HistoryMetadata };
export type HistoryQuery = {
  q: string;
  verdict: string;
  pipeline: string;
  sort: string;
  pinned_only: boolean;
  offset: number;
  clip_id?: string;
};
export type HistoryCleanupRequest = {
  mode:
    | "all"
    | "keep_latest"
    | "older_than_days"
    | "deduplicate"
    | "legacy_pipeline"
    | "video_only";
  days: number;
  keep_count: number;
  include_pinned: boolean;
  dry_run?: boolean;
};
export type HistoryCleanupResult = {
  mode: string;
  dry_run: boolean;
  matched_count: number;
  matched_ids?: string[];
  deleted_ids?: string[];
  estimated_freed_bytes?: number;
  freed_bytes?: number;
  pinned_protected_count: number;
  skipped_ids: string[];
  orphan_file_count?: number;
  orphan_files_removed?: number;
  storage: HistoryStorageStats;
};
type HistoryPage = {
  items: HistorySummary[];
  total: number;
  storage: HistoryStorageStats;
};
const initialQuery: HistoryQuery = {
  q: "",
  verdict: "all",
  pipeline: "all",
  sort: "newest",
  pinned_only: false,
  offset: 0,
};
function jsonBody(value: unknown, method = "POST") {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  };
}
export type Result = {
  history?: HistoryMetadata;
  job_id?: string;
  stitched_merges?: number;
  fps_info?: Pick<
    Clip,
    "fps" | "source_fps" | "effective_fps" | "fps_action" | "fps_warning"
  >;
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

function useHistory(
  job: Job | undefined,
  update: React.Dispatch<React.SetStateAction<Job | undefined>>,
) {
  const [historyItems, items] = useState<HistorySummary[]>([]),
    [historyTotal, total] = useState(0),
    [historyStorage, storage] = useState<HistoryStorageStats>(),
    [historyQuery, setHistoryQuery] = useState(initialQuery),
    [historyLoading, loading] = useState(false),
    [historyError, error] = useState(""),
    [selectedHistoryId, select] = useState<string>(),
    [selectedHistoryReport, detail] = useState<Result>(),
    [historyDetailLoading, reading] = useState(false);
  const lists = useRef(0),
    details = useRef(0);
  const loadHistory = useCallback(async (query: HistoryQuery) => {
    const seq = ++lists.current;
    loading(true);
    error("");
    try {
      const params = new URLSearchParams(
        Object.entries(query).map(([k, v]) => [k, String(v)]),
      );
      const page = await request<HistoryPage>("history?" + params);
      if (seq !== lists.current) return;
      items(page.items);
      total(page.total);
      storage(page.storage);
      if (!page.items.length && query.offset)
        setHistoryQuery({ ...query, offset: 0 });
      detail((old) => {
        const meta = page.items.find(
          (x) => x.id === (old?.history?.id ?? old?.job_id),
        );
        return old && meta
          ? { ...old, history: meta, video_url: meta.video_url ?? "" }
          : old;
      });
      return page;
    } catch (e) {
      if (seq === lists.current) error(String(e));
    } finally {
      if (seq === lists.current) loading(false);
    }
  }, []);
  const selectHistoryReport = useCallback(async (id: string) => {
    const seq = ++details.current;
    select(id);
    detail(undefined);
    reading(true);
    error("");
    try {
      const data = await request<HistoryReportDetail>("history/" + id);
      if (seq === details.current) detail(data);
    } catch (e) {
      if (seq === details.current) {
        error(String(e));
        select(undefined);
      }
    } finally {
      if (seq === details.current) reading(false);
    }
  }, []);
  useEffect(() => {
    if (job?.status === "completed" && job.result) {
      ++details.current;
      reading(false);
      select(job.id);
      detail({ ...job.result, job_id: job.id });
      setHistoryQuery({ ...initialQuery });
    }
  }, [job]);
  useEffect(() => {
    const t = setTimeout(
      () => void loadHistory(historyQuery),
      historyQuery.q ? 220 : 0,
    );
    return () => clearTimeout(t);
  }, [historyQuery, loadHistory]);
  async function updateHistoryReport(
    id: string,
    change: Partial<Pick<HistoryMetadata, "note" | "pinned">>,
  ) {
    try {
      const meta = await request<HistorySummary>(
        "history/" + id,
        jsonBody(change, "PATCH"),
      );
      detail((old) =>
        old && (old.history?.id ?? old.job_id) === id
          ? { ...old, history: meta }
          : old,
      );
      await loadHistory(historyQuery);
    } catch (e) {
      error(String(e));
    }
  }
  const previewHistoryCleanup = useCallback(
    (options: HistoryCleanupRequest) =>
      request<HistoryCleanupResult>(
        "history/cleanup",
        jsonBody({ ...options, dry_run: true }),
      ),
    [],
  );
  async function remove(
    ids: string[],
    options?: HistoryCleanupRequest,
    batch = false,
  ) {
    const current = selectedHistoryId;
    const release = current && (options || ids.includes(current));
    const seq = details.current + (release ? 1 : 0);
    if (release) {
      ++details.current;
      select(undefined);
      detail(undefined);
      reading(true);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    try {
      const result = options
        ? await request<HistoryCleanupResult>(
            "history/cleanup",
            jsonBody({ ...options, dry_run: false }),
          )
        : batch
          ? await request<{ deleted_ids: string[]; skipped_ids: string[] }>(
              "history/delete-batch",
              jsonBody({ ids }),
            )
          : await request("history/" + ids[0], { method: "DELETE" }).then(
              () => ({ deleted_ids: ids, skipped_ids: [] }),
            );
      const deleted = result.deleted_ids ?? [];
      update((old) => (old && deleted.includes(old.id) ? undefined : old));
      const page = await loadHistory(historyQuery);
      if (release && seq === details.current) {
        const index = historyItems.findIndex((x) => x.id === current);
        const next =
          !deleted.includes(current) || options?.mode === "video_only"
            ? current
            : (page?.items[Math.max(0, index)]?.id ?? page?.items[0]?.id);
        if (next) await selectHistoryReport(next);
        else reading(false);
      }
      if (result.skipped_ids.length)
        error(
          "已跳过 " +
            result.skipped_ids.length +
            " 项，请检查运行状态或文件占用",
        );
      return result;
    } catch (e) {
      if (release && seq === details.current)
        await selectHistoryReport(current);
      error(String(e));
    }
  }
  return {
    historyItems,
    historyTotal,
    historyStorage,
    historyQuery,
    historyLoading,
    historyError,
    selectedHistoryId,
    selectedHistoryReport,
    historyDetailLoading,
    loadHistory,
    setHistoryQuery,
    selectHistoryReport,
    updateHistoryReport,
    deleteHistoryReport: (id: string) => remove([id]),
    deleteHistoryBatch: (ids: string[]) => remove(ids, undefined, true),
    previewHistoryCleanup,
    runHistoryCleanup: (options: HistoryCleanupRequest) => remove([], options),
  };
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
  const history = useHistory(job, update);
  return {
    ...history,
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
