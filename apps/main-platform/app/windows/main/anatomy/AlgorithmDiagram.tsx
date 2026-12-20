import { useId } from "react";
import { TimelineExample } from "./TimelineExample";

type Stage = "pose" | "graph" | "flow" | "likelihood" | "timeline";

const poseJoints: readonly Joint[] = [
  [0, 9],
  [-4, 6],
  [4, 6],
  [-9, 9],
  [9, 9],
  [-13, 23],
  [13, 23],
  [-18, 38],
  [18, 37],
  [-15, 50],
  [22, 45],
  [-8, 45],
  [8, 45],
  [-11, 61],
  [10, 61],
  [-13, 76],
  [14, 76],
];
const limbs = [
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 4],
  [3, 5],
  [4, 6],
  [5, 6],
  [5, 7],
  [7, 9],
  [6, 8],
  [8, 10],
  [5, 11],
  [6, 12],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
];

type Joint = readonly [number, number];

function neckPosition(points: readonly Joint[]): Joint {
  const [leftX, leftY] = points[5];
  const [rightX, rightY] = points[6];
  return [(leftX + rightX) / 2, (leftY + rightY) / 2];
}

const motionFrames = [
  {
    x: 53,
    time: "t",
    offsets: {
      7: [-3, -2],
      9: [-8, -6],
      10: [-8, 5],
      15: [-6, 0],
      16: [4, -6],
    },
  },
  {
    x: 126,
    time: "t+1",
    offsets: {
      7: [-1, -1],
      9: [-5, -2],
      10: [-4, 2],
      13: [2, -2],
      15: [-2, -1],
      16: [7, -4],
    },
  },
  {
    x: 267,
    time: "t+23",
    offsets: {
      5: [-1, -2],
      6: [2, -2],
      7: [5, 2],
      9: [5, 3],
      8: [3, -8],
      10: [7, -14],
      13: [-3, -2],
      15: [-7, -5],
      16: [4, 0],
    },
  },
].map(({ x, time, offsets }) => {
  const adjustments: Partial<Record<number, readonly number[]>> = offsets;
  const points = poseJoints.map(([px, py], index): Joint => {
    const [dx, dy] = adjustments[index] ?? [0, 0];
    return [px + dx, py + dy];
  });
  return { x, time, points };
});

const trackedWrist = 10;

function Skeleton({
  x,
  y,
  neck = false,
  lean = 0,
  centered = false,
  frame = poseJoints,
  highlightJoint,
}: {
  x: number;
  y: number;
  neck?: boolean;
  lean?: number;
  centered?: boolean;
  frame?: readonly Joint[];
  highlightJoint?: number;
}) {
  const points = frame.map(
    ([px, py]): Joint => [px + (lean * (76 - py)) / 76, py],
  );
  const [neckX, neckY] = neckPosition(points);
  const xs = points.map(([px]) => px);
  const ys = points.map(([, py]) => py);
  const centerX = centered ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const centerY = centered ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  return (
    <g transform={`translate(${x - centerX} ${y - centerY})`}>
      {limbs.map(([a, b]) => (
        <line
          key={`${a}-${b}`}
          x1={points[a][0]}
          y1={points[a][1]}
          x2={points[b][0]}
          y2={points[b][1]}
        />
      ))}
      {points.map(([px, py], index) => (
        <circle
          key={index}
          cx={px}
          cy={py}
          r={index === highlightJoint ? 3.3 : 1.9}
          className={
            index === highlightJoint ? "diagram-tracked-joint" : undefined
          }
        />
      ))}
      {neck && (
        <circle className="diagram-accent" cx={neckX} cy={neckY} r="3.3" />
      )}
    </g>
  );
}

export function AlgorithmDiagram({ stage }: { stage: Stage }) {
  const arrowId = useId();
  const arrow = `url(#${arrowId})`;
  const labels: Record<Exclude<Stage, "timeline">, string> = {
    pose: "视频相邻帧中的人体关键点与同一跟踪 ID",
    graph: "颈部和手腕跨帧连接，图中略去中间帧",
    flow: "ActNorm 和通道置换后，z₁ 保持原样并控制 z₂ 的仿射变换",
    likelihood: "正常先验下的对数密度与雅可比项相加，换算成每维负对数似然",
  };
  if (stage === "timeline") return <TimelineExample />;

  return (
    <svg
      className="algorithm-diagram"
      viewBox="0 0 320 122"
      role="img"
      aria-label={labels[stage]}
    >
      <defs>
        <marker
          id={arrowId}
          viewBox="0 0 6 6"
          markerWidth="5"
          markerHeight="5"
          refX="5"
          refY="3"
          orient="auto"
        >
          <path d="M 0 0 L 6 3 L 0 6 Z" fill="#5366cf" />
        </marker>
      </defs>
      {stage === "pose" && (
        <>
          {[58, 160, 262].map((x, index) => (
            <g key={x} transform={`translate(${x} 49)`}>
              <rect
                className="diagram-frame"
                x="-36"
                y="-44"
                width="72"
                height="88"
                rx="4"
              />
              <rect
                className="diagram-track"
                x="-26"
                y="-39"
                width="52"
                height="78"
                rx="2"
              />
              <Skeleton x={0} y={0} lean={index * 3} centered />
              <text x="0" y="61" textAnchor="middle">
                t{["", "+1", "+2"][index]} · ID 08
              </text>
              {index < 2 && <path d="M 41 0 h 20" markerEnd={arrow} />}
            </g>
          ))}
        </>
      )}
      {stage === "graph" && (
        <>
          {[
            neckPosition,
            (points: readonly Joint[]) => points[trackedWrist],
          ].map((joint, index) => {
            const trail = motionFrames.map(({ x, points }) => {
              const [px, py] = joint(points);
              return [x + px, 10 + py].join(" ");
            });
            return (
              <path
                key={index}
                className={
                  index === 0
                    ? "diagram-temporal"
                    : "diagram-temporal diagram-wrist-trail"
                }
                d={`M ${trail.join(" L ")}`}
              />
            );
          })}
          {motionFrames.map(({ x, time, points }) => (
            <g key={time}>
              <Skeleton
                x={x}
                y={10}
                frame={points}
                neck
                highlightJoint={trackedWrist}
              />
              <text x={x} y="99" textAnchor="middle">
                {time}
              </text>
            </g>
          ))}
          <g
            className="diagram-omitted-frames"
            transform={`translate(${(motionFrames[1].x + motionFrames[2].x) / 2} 69)`}
          >
            <title>省略中间帧</title>
            {[-12.5, -7.5, -2.5, 2.5, 7.5, 12.5].map((dot) => (
              <circle key={dot} cx={dot} r="1.25" />
            ))}
          </g>
          <path d="M 42 104 v4 h236 v-4" />
          <text x="160" y="120" textAnchor="middle">
            24 帧 × 18 关节 × (x, y)
          </text>
        </>
      )}
      {stage === "flow" && (
        <>
          <text x="14" y="15">
            ActNorm → 通道换序 → 分为两组
          </text>
          <rect
            className="diagram-frame"
            x="13"
            y="30"
            width="50"
            height="28"
            rx="4"
          />
          <text x="38" y="48" textAnchor="middle">
            保留 z₁
          </text>
          <path d="M 63 44 H 105" markerEnd={arrow} />
          <rect
            className="diagram-frame"
            x="108"
            y="30"
            width="95"
            height="28"
            rx="4"
          />
          <text x="155" y="48" textAnchor="middle">
            时空图网络
          </text>
          <path d="M 203 44 H 229 V 76" markerEnd={arrow} />
          <text x="235" y="49">
            平移 Δ、缩放 s
          </text>
          <rect
            className="diagram-frame"
            x="13"
            y="77"
            width="88"
            height="31"
            rx="4"
          />
          <text x="57" y="96" textAnchor="middle">
            待变换 z₂
          </text>
          <path d="M 101 93 H 126" markerEnd={arrow} />
          <rect
            className="diagram-frame"
            x="129"
            y="77"
            width="177"
            height="31"
            rx="4"
          />
          <text x="217" y="96" textAnchor="middle">
            z₂′ = (z₂ + Δ) × s
          </text>
        </>
      )}
      {stage === "likelihood" && (
        <>
          <path className="diagram-axis" d="M 17 88 H 134" />
          <path
            className="diagram-density"
            d="M 20 88 C 48 88 51 35 76 31 C 104 28 102 87 132 88 Z"
          />
          <circle cx="101" cy="61" r="4" className="diagram-accent" />
          <text x="76" y="109" textAnchor="middle">
            正常先验 · log p(z)
          </text>
          <path d="M 136 63 h20" markerEnd={arrow} />
          <rect
            className="diagram-frame"
            x="160"
            y="28"
            width="146"
            height="68"
            rx="4"
          />
          <text x="233" y="48" textAnchor="middle">
            log p(z) + log |det J|
          </text>
          <path d="M 233 53 v17" markerEnd={arrow} />
          <text x="233" y="85" textAnchor="middle">
            每维负对数似然
          </text>
        </>
      )}
    </svg>
  );
}
