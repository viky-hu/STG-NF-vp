"use client";

import { useEffect, useRef, useState } from "react";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import type { MainNavKey } from "../MainWindow";
gsap.registerPlugin(useGSAP);
type TopologyType = "run" | "anatomy" | "dashboard";
const MODE_DEFINITIONS: {
  description: string;
  label: string;
  topologyType: TopologyType;
}[] = [
  {
    label: "本地视频检测",
    topologyType: "run",
    description: "选择视频，查看人体轨迹、评分覆盖率与告警区间。",
  },
  {
    label: "模型剖析",
    topologyType: "anatomy",
    description: "从姿态骨架到异常分数，逐步查看原理与 Python 实现。",
  },
  {
    label: "训练实验",
    topologyType: "dashboard",
    description: "核对自训权重、训练损失及两个基准的帧级 Micro AUC。",
  },
];
function getModeDefinition(topologyType: TopologyType) {
  return (
    MODE_DEFINITIONS.find((mode) => mode.topologyType === topologyType) ??
    MODE_DEFINITIONS[0]
  );
}

function TopologyMark({ topologyType }: { topologyType: TopologyType }) {
  if (topologyType === "anatomy") {
    return (
      <svg
        aria-hidden="true"
        className="topology-mode-nav-mark"
        viewBox="0 0 34 26"
      >
        <circle cx="7" cy="13" r="4" />
        <path d="M12 13h10" />
        <path d="m19 8 5 5-5 5" />
        <rect x="25" y="8" width="7" height="10" rx="1" />
      </svg>
    );
  }

  if (topologyType === "dashboard") {
    return (
      <svg
        aria-hidden="true"
        className="topology-mode-nav-mark"
        viewBox="0 0 34 26"
      >
        <rect x="1" y="7" width="8" height="12" rx="1" />
        <path d="M10 13h6" />
        <circle cx="19" cy="13" r="4" />
        <path d="M23 13h5" />
        <path d="m25 8 5 5-5 5" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="topology-mode-nav-mark"
      viewBox="0 0 34 26"
    >
      <circle cx="8" cy="13" r="5" />
      <path d="M14 13h9" />
      <rect x="24" y="8" width="8" height="10" rx="1" />
    </svg>
  );
}

export function TopologyModeNav({
  page,
  navigate,
}: {
  page: MainNavKey;
  navigate: (p: MainNavKey) => void;
}) {
  const [isExpanded, onOpenChange] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = page === "report" ? "run" : page;
  const activeMode = getModeDefinition(active);
  function onRequestChange(key: TopologyType) {
    onOpenChange(false);
    navigate(key);
  }
  useEffect(() => {
    function close(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") onOpenChange(false);
    }
    document.addEventListener("pointerdown", close);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useGSAP(
    () => {
      if (
        !isExpanded ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return;
      }

      const cards = rootRef.current?.querySelectorAll<HTMLElement>(
        ".topology-mode-nav-card",
      );
      if (!cards?.length) {
        return;
      }

      gsap.fromTo(
        cards,
        { autoAlpha: 0, y: 18 },
        {
          autoAlpha: 1,
          duration: 0.28,
          ease: "power3.out",
          stagger: 0.06,
          y: 0,
        },
      );
    },
    { dependencies: [isExpanded], revertOnUpdate: true, scope: rootRef },
  );

  return (
    <div ref={rootRef} className="topology-mode-nav">
      <nav
        aria-label="STG-NF 工作区"
        className={`topology-mode-nav-shell${isExpanded ? " is-expanded" : ""}`}
      >
        <div className="topology-mode-nav-head">
          <span className="topology-mode-nav-current">
            <TopologyMark topologyType={active} />
            <span>STG-NF · {activeMode.label}</span>
          </span>
          <button
            aria-expanded={isExpanded}
            aria-label={isExpanded ? "收起工作区菜单" : "打开工作区菜单"}
            className={`topology-mode-nav-toggle${isExpanded ? " is-expanded" : ""}`}
            onClick={() => onOpenChange(!isExpanded)}
            type="button"
          >
            <span />
            <span />
          </button>
        </div>
        <div aria-hidden={!isExpanded} className="topology-mode-nav-cards">
          {MODE_DEFINITIONS.map((mode) => {
            const isCurrent = mode.topologyType === active;
            return (
              <button
                key={mode.topologyType}
                aria-current={isCurrent ? "true" : undefined}
                className={`topology-mode-nav-card is-${{ run: "single", anatomy: "planner-executor", dashboard: "rag-agent" }[mode.topologyType]}${isCurrent ? " is-current" : ""}`}
                disabled={isCurrent}
                onClick={() => onRequestChange(mode.topologyType)}
                tabIndex={isExpanded ? 0 : -1}
                type="button"
              >
                <TopologyMark topologyType={mode.topologyType} />
                <strong>{mode.label.replace(" 模式", "")}</strong>
                <span>{mode.description}</span>
                {isCurrent ? <em>当前工作区</em> : null}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
