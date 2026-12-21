import { useId, useLayoutEffect, useRef, useState } from "react";
import { Activity, AudioLines, Boxes, ScanLine, Workflow } from "lucide-react";
import { createClockwiseRoundedRectPath } from "../shared/graph-svg-primitives";
import { createBoundaryAnchor } from "../topology/topology-graph-geometry";
import { useEvaluationWorkspace } from "../evaluation/EvaluationWorkspaceProvider";
import { DefenseSourceViewer } from "../profile/DefenseSourceViewer";
import { AlgorithmDiagram } from "./AlgorithmDiagram";
import sources from "./source.json";

const stages = [
  {
    id: "pose",
    name: "人体姿态",
    Icon: ScanLine,
    description:
      "YOLO11l-Pose 逐帧提取 17 个关节点及置信度。ByteTrack 跨帧关联检测框，让同一个人的姿态序列共用一个轨迹 ID。",
  },
  {
    id: "graph",
    name: "时空骨架",
    Icon: Boxes,
    description:
      "以双肩中点补出颈部，重排成 18 个关节。同一轨迹内两端有有效姿态的 1–2 帧空洞通过线性插值补齐。空间边连接同帧关节，时间边连接相邻帧的同一关节。每个连续 24 帧窗口归一化后保留 x、y 两个通道。",
  },
  {
    id: "flow",
    name: "可逆变换",
    Icon: Workflow,
    description:
      "保留 z₁，就能用同一组平移和缩放参数还原 z₂。例如 (2 + 1) × 2 = 6，倒过来 6 ÷ 2 − 1 = 2。",
  },
  {
    id: "likelihood",
    name: "姿态似然",
    Icon: Activity,
    description:
      "正常先验下的高斯对数密度与 log |det J| 相加，再取负值并按输入维度换算为 bits/dim。分数越高，表示模型认为该姿态窗口越罕见。",
  },
  {
    id: "timeline",
    name: "时间定位",
    Icon: AudioLines,
    description: null,
  },
] as const;

const nodeHeight = 66;
const graphHeight = 102;
const initialGraphWidth = 364;

export function AnatomyGraph() {
  const [selection, select] = useState({ step: 0, snippet: 0 });
  const [width, setWidth] = useState(initialGraphWidth);
  const graphRef = useRef<SVGSVGElement>(null);
  const arrowId = useId();
  const { job } = useEvaluationWorkspace();
  const stage = stages[selection.step];
  const snippets = sources[selection.step];
  const activeSource = snippets[selection.snippet];

  useLayoutEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;

    const measure = () => {
      const nextWidth = graph.clientWidth;
      if (nextWidth > 0) setWidth(nextWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(graph);
    return () => observer.disconnect();
  }, []);

  const graphPadding = Math.min(17, width * 0.04);
  const nodeGap = Math.max(11, Math.min(24, width * 0.042));
  const nodeWidth =
    (width - graphPadding * 2 - nodeGap * (stages.length - 1)) / stages.length;
  const nodes = stages.map((item, index) => ({
    id: item.id,
    x: graphPadding + nodeWidth / 2 + index * (nodeWidth + nodeGap),
    y: graphHeight / 2,
    width: nodeWidth,
    height: nodeHeight,
  }));

  return (
    <section
      className="evaluation-page local-page local-page-full anatomy-page"
      aria-label="模型剖析"
    >
      <div className="anatomy-layout">
        <div className="anatomy-explanation">
          <div className="anatomy-rail overview-map-frame">
            <svg
              ref={graphRef}
              className="anatomy-graph"
              height={graphHeight}
              viewBox={`0 0 ${width} ${graphHeight}`}
              aria-label="姿态异常检测流程"
            >
              <defs>
                <marker
                  id={arrowId}
                  viewBox="0 0 6 6"
                  markerUnits="userSpaceOnUse"
                  markerWidth="10"
                  markerHeight="10"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M 0 0 L 6 3 L 0 6 Z" fill="context-stroke" />
                </marker>
              </defs>
              {nodes.slice(1).map((target, index) => {
                const source = nodes[index];
                const a = createBoundaryAnchor(source, target);
                const b = createBoundaryAnchor(target, source);
                const isActive =
                  index === selection.step || index + 1 === selection.step;
                return (
                  <g
                    className={
                      isActive
                        ? "topology-risk-edge is-active"
                        : "topology-risk-edge"
                    }
                    key={target.id}
                  >
                    <path
                      className="topology-risk-edge-stroke"
                      d={`M ${a.x + 1} ${a.y} L ${b.x - 2} ${b.y}`}
                      stroke={isActive ? "#5366ef" : "#8797e2"}
                      markerEnd={`url(#${arrowId})`}
                    />
                  </g>
                );
              })}
              {nodes.map((node, index) => {
                const { name, Icon } = stages[index];
                const top = node.y - node.height / 2;
                const outline = createClockwiseRoundedRectPath(node, 5);
                const active = index === selection.step;
                const activate = () => select({ step: index, snippet: 0 });
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={name}
                    aria-pressed={active}
                    className={
                      active
                        ? "overview-r4-node anatomy-stage is-selected"
                        : "overview-r4-node anatomy-stage"
                    }
                    onClick={activate}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        activate();
                      }
                    }}
                  >
                    <path d={outline} className="overview-r4-node-surface" />
                    <path d={outline} className="anatomy-stage-outline" />
                    <Icon
                      x={node.x - 10}
                      y={top + 11}
                      size={20}
                      className="overview-r4-node-icon"
                      aria-hidden="true"
                    />
                    <text
                      x={node.x}
                      y={top + 51}
                      textAnchor="middle"
                      className="overview-r4-node-label"
                      style={{ fontSize: Math.min(12, nodeWidth / 4.5) }}
                    >
                      {name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <article
            className="anatomy-detail"
            aria-labelledby="anatomy-stage-title"
          >
            <header>
              <h2 id="anatomy-stage-title">{stage.name}</h2>
              <span>原理示意</span>
            </header>
            <div className="anatomy-detail-body" key={stage.id} tabIndex={0}>
              <AlgorithmDiagram stage={stage.id} />
              {stage.id === "pose" && (
                <div className="pose-tensor">
                  <strong>送入 PyTorch 的姿态张量</strong>
                  <code>(N, C, T, V) = (批大小, 2, 24, 18)</code>
                  <span>N 是批内窗口数，C 是 x、y 坐标，T 是帧数，V 是关节数。</span>
                </div>
              )}
              {stage.description && <p>{stage.description}</p>}
            </div>
            {job?.result && (
              <div className="anatomy-trace">
                当前任务 · {job.result.clip.name} · {job.result.people_tracked}{" "}
                条轨迹 · {job.result.scored_frame_count} 个可评分帧
              </div>
            )}
          </article>
        </div>
        <DefenseSourceViewer
          source={activeSource}
          choices={snippets}
          selected={selection.snippet}
          onSelect={(snippet) => select({ step: selection.step, snippet })}
        />
      </div>
    </section>
  );
}
