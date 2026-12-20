import { ArrowDown, ArrowRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

const firstFrame = 112;
const threshold = 7;
const scores = [4.8, 6.2, 7.8, 8.4, 7.5, null, 8.1, 5.5];
const scoreFloor = 3.8;
const scoreCeiling = 9.4;
const scoreTicks = [4, 5, 6, 8, 9];
const alertStart = 114;
const alertEnd = 116;

export function TimelineExample() {
  const plotRef = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 340, height: 165 });

  useLayoutEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;

    const measure = () => {
      if (plot.clientWidth && plot.clientHeight) {
        setSize({ width: plot.clientWidth, height: plot.clientHeight });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  const plotLeft = 32;
  const plotRight = width - 10;
  const plotTop = 27;
  const baseline = height - 32;
  const columnWidth = (plotRight - plotLeft) / scores.length;
  const centerX = (index: number) => plotLeft + (index + 0.5) * columnWidth;
  const scoreY = (score: number) =>
    baseline -
    ((score - scoreFloor) / (scoreCeiling - scoreFloor)) * (baseline - plotTop);

  return (
    <div className="timeline-example">
      <section className="timeline-window" aria-label="窗口分数落到中心帧">
        <div
          className="timeline-window-span"
          aria-label="第 100 到 123 帧，共 24 帧"
        >
          <span>100</span>
          <strong>24 帧窗口</strong>
          <span>123</span>
        </div>
        <ArrowDown size={22} aria-hidden="true" />
        <div className="timeline-center">
          <span>
            第 <b>112</b> 帧
          </span>
          <ArrowRight size={18} aria-hidden="true" />
          <strong>分数 4.8</strong>
        </div>
      </section>

      <section className="timeline-scoring" aria-label="从帧分数找告警区间">
        <h3>连续 3 帧超阈即告警</h3>
        <div className="timeline-chart-area" ref={plotRef}>
          <svg
            className="timeline-chart"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="阈值为 7.0。第 114、115、116 帧分数分别为 7.8、8.4、7.5，组成告警区间。第 117 帧缺少评分，第 118 帧单独超阈。"
          >
            <text x={plotLeft} y="16" className="timeline-chart-label">
              异常分数
            </text>
            <rect
              className="timeline-alert-band"
              x={plotLeft + (alertStart - firstFrame) * columnWidth}
              y={plotTop}
              width={(alertEnd - alertStart + 1) * columnWidth}
              height={baseline - plotTop}
              rx="4"
            />
            {scoreTicks.map((tick) => (
              <g key={tick}>
                <path
                  className="timeline-gridline"
                  d={`M ${plotLeft} ${scoreY(tick)} H ${plotRight}`}
                />
                <text
                  className="timeline-tick"
                  x={plotLeft - 8}
                  y={scoreY(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {tick}
                </text>
              </g>
            ))}
            <path
              className="timeline-axis"
              d={`M ${plotLeft} ${baseline} H ${plotRight}`}
            />
            <path
              className="timeline-threshold"
              d={`M ${plotLeft} ${scoreY(threshold)} H ${plotRight}`}
            />
            <text
              className="timeline-threshold-label"
              x={plotLeft - 6}
              y={scoreY(threshold)}
              textAnchor="end"
              dominantBaseline="middle"
            >
              7.0
            </text>
            <text
              className="timeline-threshold-label"
              x={plotRight - 5}
              y="16"
              textAnchor="end"
            >
              示例阈值
            </text>
            {scores.map((score, index) => {
              const frame = firstFrame + index;
              const color =
                frame >= alertStart && frame <= alertEnd ? "is-alert" : "";
              const y = score === null ? baseline : scoreY(score);
              const prior = scores[index - 1];
              const x = centerX(index);
              return (
                <g key={frame} className={color}>
                  {score !== null && prior != null && (
                    <path
                      className="timeline-series"
                      d={`M ${centerX(index - 1)} ${scoreY(prior)} L ${x} ${y}`}
                    />
                  )}
                  {score === null ? (
                    <>
                      <path
                        className="timeline-gap"
                        d={`M ${x} ${plotTop} V ${baseline}`}
                      />
                      <text
                        className="timeline-gap-label"
                        x={x}
                        y={baseline - 10}
                        textAnchor="middle"
                      >
                        未评分
                      </text>
                    </>
                  ) : (
                    <>
                      <circle
                        className="timeline-point"
                        cx={x}
                        cy={y}
                        r="4.5"
                      />
                      {(color || index === 0) && (
                        <text
                          className="timeline-score"
                          x={x}
                          y={y + (score > threshold ? -11 : 20)}
                          textAnchor="middle"
                        >
                          {score.toFixed(1)}
                        </text>
                      )}
                    </>
                  )}
                  <text
                    className="timeline-frame"
                    x={x}
                    y={baseline + 20}
                    textAnchor="middle"
                  >
                    {frame}
                  </text>
                </g>
              );
            })}
            <text
              className="timeline-chart-label"
              x={plotLeft - 8}
              y={baseline + 20}
              textAnchor="end"
            >
              帧
            </text>
          </svg>
        </div>
        <div className="timeline-outcome">
          <strong>告警 · 第 114–116 帧</strong>
          <span>117 帧未评分，连续计数中断。</span>
        </div>
      </section>
    </div>
  );
}
