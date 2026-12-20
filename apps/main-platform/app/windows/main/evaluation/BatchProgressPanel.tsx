import { ReportSummaryPanel } from "./ReportSummaryPanel";
import { useEvaluationWorkspace } from "./EvaluationWorkspaceProvider";
export function BatchProgressPanel() {
  const { job, navigate, reset, cancel, active, resume } =
    useEvaluationWorkspace();
  if (!job) return null;
  return (
    <section className="evaluation-batch-panel local-panel">
      <header className="evaluation-batch-heading">
        <div>
          <span className="evaluation-eyebrow">
            INFERENCE · {job.id.slice(0, 8)}
          </span>
          <h2>
            {job.progress}%　{job.result?.verdict || job.message}
          </h2>
        </div>
      </header>
      <progress value={job.progress} max="100" />
      {job.result ? (
        <>
          <video
            controls
            className="local-preview"
            src={job.result.video_url}
          />
          <ReportSummaryPanel r={job.result} />
        </>
      ) : (
        <div className="local-stages">
          {[
            "载入模型",
            "姿态提取与追踪",
            "时空图似然计算",
            "骨架渲染及编码",
          ].map((x, i) => (
            <p
              className={job.progress >= [1, 5, 61, 82][i] ? "reached" : ""}
              key={x}
            >
              0{i + 1}　{x}
            </p>
          ))}
        </div>
      )}
      <div className="local-actions">
        {active ? (
          <button onClick={cancel}>取消检测</button>
        ) : (
          <button onClick={reset}>重新选片</button>
        )}
        {job.status === "disconnected" && (
          <button onClick={resume}>重新连接</button>
        )}
        <button onClick={() => navigate("anatomy")}>模型剖析</button>
        {job.result && (
          <button
            className="evaluation-primary-button"
            onClick={() => navigate("report")}
          >
            查看报告
          </button>
        )}
      </div>
    </section>
  );
}
