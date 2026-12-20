import { useState, useMemo, useEffect, useRef } from "react";
import { Filter, Clipboard, TerminalSquare } from "lucide-react";
import {
  useEvaluationWorkspace,
  type Log,
} from "./EvaluationWorkspaceProvider";
import { TestCaseSelector } from "./TestCaseSelector";
import { BatchProgressPanel } from "./BatchProgressPanel";
const EVENT_KINDS = [
  "全部事件",
  "RUNNER",
  "POSE",
  "FLOW",
  "VIDEO",
  "RESULT",
  "ERROR",
];
type EventKind = string;
const eventText = (e: Log) => e.message,
  eventKind = (e: Log) => e.kind,
  safePayload = (e: Log) => e.progress + "%",
  formatTime = (t: number) =>
    new Date(t * 1000).toLocaleTimeString("zh-CN", { hour12: false });
export function EvaluationTerminal({ events }: { events: Log[] }) {
  const terminalRef = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<EventKind>("全部事件");
  const [query, setQuery] = useState("");
  const filteredEvents = useMemo(
    () =>
      events.filter((event) => {
        const matchesKind = kind === "全部事件" || eventKind(event) === kind;
        const haystack =
          `${eventText(event)} ${safePayload(event)}`.toLowerCase();
        return matchesKind && haystack.includes(query.trim().toLowerCase());
      }),
    [events, kind, query],
  );
  useEffect(() => {
    if (terminalRef.current)
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
  }, [filteredEvents.length]);
  const copyLog = async () => {
    await navigator.clipboard?.writeText(
      filteredEvents
        .map(
          (event) =>
            `${formatTime(event.time)} ${eventText(event)} ${safePayload(event)}`,
        )
        .join("\n"),
    );
  };
  return (
    <section className="evaluation-terminal-panel" aria-label="后端语义控制台">
      <header className="evaluation-panel-header">
        <div>
          <span className="evaluation-eyebrow">BACKEND TRACE</span>
          <h2>
            <TerminalSquare size={17} /> Runner terminal
          </h2>
        </div>
        <button
          className="evaluation-icon-button"
          type="button"
          title="复制当前日志"
          aria-label="复制当前日志"
          onClick={() => void copyLog()}
        >
          <Clipboard size={15} />
        </button>
      </header>
      <div className="evaluation-terminal-toolbar">
        <label>
          <Filter size={13} />
          <span className="evaluation-visually-hidden">筛选事件类型</span>
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as EventKind)}
          >
            {EVENT_KINDS.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索事件"
          aria-label="搜索事件"
        />
      </div>
      <div ref={terminalRef} className="evaluation-terminal" tabIndex={0}>
        {filteredEvents.length === 0
          ? null
          : filteredEvents.map((event) => (
              <div
                className="evaluation-log-line"
                key={`${event.kind}:${event.seq}`}
              >
                <time>{formatTime(event.time)}</time>
                <b className={`is-${eventKind(event).toLowerCase()}`}>
                  {eventKind(event)}
                </b>
                <span>{eventText(event)}</span>
                {safePayload(event) && <small>{safePayload(event)}</small>}
              </div>
            ))}
      </div>
    </section>
  );
}

export function EvaluationRunWorkspace() {
  const { status, job } = useEvaluationWorkspace();
  return (
    <section className="evaluation-page evaluation-run-page local-page local-page-full" aria-label="视频检测">
      {status?.checkpoint_ready === false && <p role="status">自训权重未就绪</p>}
      {job ? (
        <div className="local-grid">
          <BatchProgressPanel />
          <EvaluationTerminal events={job.events} />
        </div>
      ) : (
        <TestCaseSelector />
      )}
    </section>
  );
}
