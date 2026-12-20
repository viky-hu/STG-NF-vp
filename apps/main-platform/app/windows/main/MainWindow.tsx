"use client";

import { useCallback, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { LINE_DRAW_EASE } from "../shared/animation";
import { MainLineSidebar, type MainLineSidebarItem } from "./MainLineSidebar";
import { MainSidebarToggleButton } from "./MainSidebarToggleButton";

import {
  EvaluationWorkspaceProvider,
  Workspace,
} from "./evaluation/EvaluationWorkspaceProvider";
type SidebarContentMetrics = {
  collapsedInlineSize: number;
  openInlineSize: number;
};

gsap.registerPlugin(useGSAP);

type RectAttrs = {
  height: number;
  width: number;
  x: number;
  y: number;
};

type MainLayout = {
  brandX: number;
  brandY: number;
  cmX: number;
  cmY: number;
  contentCollapsedLeft: number;
  contentCollapsedInlineSize: number;
  fullHeight: number;
  fullWidth: number;
  insetX: number;
  lineHeight: number;
  lineBottom: number;
  lineTop: number;
  contentBottom: number;
  contentLeft: number;
  contentOpenInlineSize: number;
  contentRight: number;
  contentTop: number;
  mainSurface: RectAttrs;
  separator: RectAttrs;
  sidebarLeft: number;
  sidebarToggleCollapsedLeft: number;
  sidebarTop: number;
  sidebarWidth: number;
  topSurface: RectAttrs;
};

const LOGICAL_SCREEN_WIDTH = 34;
const LOGICAL_SCREEN_HEIGHT = 19;
const SIDEBAR_WIDTH_UNITS = 5.65;
const SIDEBAR_WIDTH_MIN = 224;
const SIDEBAR_WIDTH_MAX = 252;
const SIDEBAR_TO_CONTENT_GAP_UNITS = 0.3;
const SIDEBAR_TOGGLE_SIZE = 44;
export type MainNavKey = "run" | "anatomy" | "report" | "dashboard";
const MAIN_NAV_ITEMS: MainLineSidebarItem[] = [
  { key: "run", english: "DETECTION", label: "视频检测" },
  { key: "anatomy", english: "ANATOMY", label: "模型剖析" },
  { key: "report", english: "REPORT", label: "检测报告" },
  { key: "dashboard", english: "EXPERIMENT", label: "训练实验" },
];
function createSnapper(devicePixelRatio: number) {
  return (value: number) =>
    Math.round(value * devicePixelRatio) / devicePixelRatio;
}

function getMainLayout(): MainLayout {
  const fullWidth = window.innerWidth;
  const fullHeight = window.innerHeight;
  const devicePixelRatio = window.devicePixelRatio || 1;
  const snap = createSnapper(devicePixelRatio);
  const cmX = fullWidth / LOGICAL_SCREEN_WIDTH;
  const cmY = fullHeight / LOGICAL_SCREEN_HEIGHT;
  const lineHeight = snap(3 / devicePixelRatio);
  const y1 = snap(2 * cmY);
  const insetX = snap(2 * cmX);
  const lineTop = snap(y1 - lineHeight / 2);
  const lineBottom = snap(lineTop + lineHeight);
  const finalWidth = Math.max(snap(fullWidth - insetX * 2), lineHeight);
  const sidebarLeft = snap(1.25 * cmX);
  const sidebarTop = snap(lineBottom + 1.25 * cmY);
  const sidebarMaxWidth = Math.max(snap(fullWidth - insetX * 2), 220);
  const sidebarWidth = Math.min(
    Math.max(snap(SIDEBAR_WIDTH_UNITS * cmX), SIDEBAR_WIDTH_MIN),
    Math.min(sidebarMaxWidth, SIDEBAR_WIDTH_MAX),
  );
  const contentLeft = snap(
    sidebarLeft + sidebarWidth + SIDEBAR_TO_CONTENT_GAP_UNITS * cmX,
  );
  const sidebarToggleCollapsedLeft = snap(Math.max(16, cmX * 0.52));
  const contentCollapsedLeft = snap(
    sidebarToggleCollapsedLeft + SIDEBAR_TOGGLE_SIZE + Math.max(16, cmX * 0.55),
  );
  const contentTop = snap(lineBottom + 0.72 * cmY);
  const contentRight = snap(1.78 * cmX);
  const contentBottom = snap(1.1 * cmY);
  const contentOpenInlineSize = snap(
    Math.max(fullWidth - contentLeft - contentRight, 0),
  );
  const contentCollapsedInlineSize = snap(
    Math.max(fullWidth - contentCollapsedLeft - contentRight, 0),
  );

  return {
    brandX: insetX,
    brandY: snap(lineTop - 0.55 * cmY),
    cmX,
    cmY,
    contentCollapsedLeft,
    contentCollapsedInlineSize,
    contentBottom,
    contentLeft,
    contentOpenInlineSize,
    contentRight,
    contentTop,
    fullHeight,
    fullWidth,
    insetX,
    lineHeight,
    lineBottom,
    lineTop,
    sidebarLeft,
    sidebarToggleCollapsedLeft,
    sidebarTop,
    sidebarWidth,
    topSurface: {
      x: 0,
      y: 0,
      width: fullWidth,
      height: Math.max(lineTop, 0),
    },
    separator: {
      x: insetX,
      y: lineTop,
      width: finalWidth,
      height: lineHeight,
    },
    mainSurface: {
      x: 0,
      y: lineBottom,
      width: fullWidth,
      height: Math.max(fullHeight - lineBottom, 0),
    },
  };
}

function setRectAttrs(rect: SVGRectElement, attrs: RectAttrs) {
  gsap.set(rect, {
    attr: attrs,
  });
}

function setPxVar(element: HTMLElement, name: string, value: number) {
  element.style.setProperty(name, `${value}px`);
}

function restoreContentPageShell(pageShell: HTMLDivElement | null) {
  if (!pageShell) {
    return;
  }
  gsap.set(pageShell, {
    autoAlpha: 1,
    pointerEvents: "auto",
    y: 0,
  });
}

export function MainWindow({
  initial,
  onExit,
}: {
  initial: MainNavKey;
  onExit: () => void;
}) {
  const [activeNavKey, setActiveNavKey] = useState<MainNavKey>(initial);
  const [renderedNavKey, setRenderedNavKey] = useState<MainNavKey>(initial);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSidebarGraphFrozen, setIsSidebarGraphFrozen] = useState(false);
  const [, setSidebarContentMetrics] = useState<SidebarContentMetrics>({
    collapsedInlineSize: 0,
    openInlineSize: 0,
  });
  const rootRef = useRef<HTMLElement>(null);
  const contentPageRef = useRef<HTMLDivElement>(null);
  const contentSwapTimelineRef = useRef<gsap.core.Timeline | null>(null);
  const sidebarCollapseTimelineRef = useRef<gsap.core.Timeline | null>(null);
  const isSidebarCollapsedRef = useRef(false);
  const isSidebarGraphFrozenRef = useRef(false);
  const navigationTargetRef = useRef<MainNavKey | null>(null);
  const topSurfaceRef = useRef<SVGRectElement>(null);
  const mainSurfaceRef = useRef<SVGRectElement>(null);
  const separatorRef = useRef<SVGRectElement>(null);
  const brandRef = useRef<SVGTextElement>(null);

  isSidebarCollapsedRef.current = isSidebarCollapsed;
  isSidebarGraphFrozenRef.current = isSidebarGraphFrozen;

  const setSidebarGraphFrozen = useCallback((nextIsFrozen: boolean) => {
    isSidebarGraphFrozenRef.current = nextIsFrozen;
    rootRef.current?.setAttribute(
      "data-sidebar-graph-frozen",
      String(nextIsFrozen),
    );
    setIsSidebarGraphFrozen(nextIsFrozen);
  }, []);

  const handleSidebarToggle = useCallback(() => {
    const nextIsCollapsed = !isSidebarCollapsedRef.current;
    isSidebarCollapsedRef.current = nextIsCollapsed;
    if (nextIsCollapsed) {
      setSidebarGraphFrozen(true);
    }
    rootRef.current?.setAttribute(
      "data-sidebar-collapsed",
      String(nextIsCollapsed),
    );
    setIsSidebarCollapsed(nextIsCollapsed);

    const collapseTimeline = sidebarCollapseTimelineRef.current;

    if (!collapseTimeline) {
      if (!nextIsCollapsed) {
        setSidebarGraphFrozen(false);
      }
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      collapseTimeline.pause(nextIsCollapsed ? 1 : 0);
      if (!nextIsCollapsed) {
        setSidebarGraphFrozen(false);
      }
      return;
    }

    if (nextIsCollapsed) {
      sidebarCollapseTimelineRef.current?.play();
      return;
    }

    sidebarCollapseTimelineRef.current?.reverse();
  }, [setSidebarGraphFrozen]);

  const handleMainNavSelect = useCallback(
    (nextNavKey: MainNavKey) => {
      if (nextNavKey === activeNavKey) {
        return;
      }

      const pageShell = contentPageRef.current;

      contentSwapTimelineRef.current?.kill();

      navigationTargetRef.current = nextNavKey;
      restoreContentPageShell(pageShell);
      setActiveNavKey(nextNavKey);

      if (!pageShell || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        navigationTargetRef.current = null;
        setRenderedNavKey(nextNavKey);
        return;
      }

      contentSwapTimelineRef.current = gsap.timeline({
        onComplete: () => {
          const targetNavKey = navigationTargetRef.current ?? nextNavKey;
          if (targetNavKey !== nextNavKey) {
            return;
          }
          setRenderedNavKey(targetNavKey);
          navigationTargetRef.current = null;
          contentSwapTimelineRef.current = null;
        },
        onInterrupt: () => {
          restoreContentPageShell(pageShell);
          if (navigationTargetRef.current === nextNavKey) {
            navigationTargetRef.current = null;
          }
          contentSwapTimelineRef.current = null;
        },
      });

      contentSwapTimelineRef.current
        .set(pageShell, { pointerEvents: "none" })
        .to(pageShell, {
          autoAlpha: 0,
          duration: 0.22,
          ease: "power2.in",
          y: 8,
        });
    },
    [activeNavKey],
  );

  useGSAP(
    () => {
      const root = rootRef.current;
      const topSurface = topSurfaceRef.current;
      const mainSurface = mainSurfaceRef.current;
      const separator = separatorRef.current;
      const brand = brandRef.current;

      if (
        !root ||
        !topSurface ||
        !mainSurface ||
        !separator ||
        !brand
      ) {
        return;
      }

      const sidebar = root.querySelector<HTMLElement>(".main-line-sidebar");
      const contentRegion = root.querySelector<HTMLElement>(
        ".main-content-region",
      );
      const sidebarToggleButton = root.querySelector<HTMLElement>(
        ".main-sidebar-toggle-button",
      );
      const sidebarToggleIcon = root.querySelector<SVGGElement>(
        ".main-sidebar-toggle-icon",
      );
      const sidebarItems = gsap.utils.toArray<HTMLElement>(
        ".main-line-sidebar-item",
        root,
      );
      if (
        !sidebar ||
        !contentRegion ||
        !sidebarToggleButton ||
        !sidebarToggleIcon
      ) {
        return;
      }


      const renderSurfaceLayout = (layout: MainLayout) => {
        setRectAttrs(topSurface, layout.topSurface);
        setRectAttrs(mainSurface, layout.mainSurface);
        gsap.set(brand, { attr: { x: layout.brandX, y: layout.brandY } });
        setPxVar(root, "--main-cm-x", layout.cmX);
        setPxVar(root, "--main-cm-y", layout.cmY);
        setPxVar(root, "--main-separator-y", layout.lineTop);
        setPxVar(root, "--main-separator-height", layout.lineHeight);
        setPxVar(root, "--main-sidebar-left", layout.sidebarLeft);
        setPxVar(root, "--main-sidebar-top", layout.sidebarTop);
        setPxVar(root, "--main-sidebar-width", layout.sidebarWidth);
        setPxVar(root, "--main-sidebar-toggle-left", layout.sidebarLeft);
        setPxVar(root, "--main-content-bottom", layout.contentBottom);
        setPxVar(root, "--main-content-left", layout.contentLeft);
        setPxVar(
          root,
          "--main-content-open-inline-size",
          layout.contentOpenInlineSize,
        );
        setPxVar(
          root,
          "--main-content-collapsed-inline-size",
          layout.contentCollapsedInlineSize,
        );
        setPxVar(root, "--main-content-right", layout.contentRight);
        setPxVar(root, "--main-content-top", layout.contentTop);
        setSidebarContentMetrics({
          collapsedInlineSize: layout.contentCollapsedInlineSize,
          openInlineSize: layout.contentOpenInlineSize,
        });
      };

      const createSidebarCollapseTimeline = (layout: MainLayout) => {
        const timeline = gsap.timeline({
          onReverseComplete: () => {
            if (!isSidebarCollapsedRef.current) {
              setSidebarGraphFrozen(false);
            }
          },
          paused: true,
          defaults: {
            duration: 0.6,
            ease: "power3.inOut",
          },
        });

        timeline
          .addLabel("collapse", 0)
          .to(
            sidebar,
            {
              autoAlpha: 0,
              duration: 0.48,
              x: -layout.sidebarWidth - Math.max(18, layout.cmX * 0.36),
            },
            "collapse",
          )
          .to(
            sidebarItems,
            {
              autoAlpha: 0,
              duration: 0.3,
              stagger: 0.025,
              x: -10,
              y: 4,
            },
            "collapse",
          )
          .to(
            root,
            {
              "--main-content-left": `${layout.contentCollapsedLeft}px`,
            },
            "collapse",
          )
          .to(
            sidebarToggleButton,
            {
              x: layout.sidebarToggleCollapsedLeft - layout.sidebarLeft,
            },
            "collapse",
          )
          .to(
            sidebarToggleIcon,
            {
              rotation: 180,
              svgOrigin: "22 22",
            },
            "collapse",
          );

        return timeline;
      };

      const renderSettledLayout = (layout = getMainLayout()) => {
        sidebarCollapseTimelineRef.current?.kill();
        renderSurfaceLayout(layout);
        setRectAttrs(separator, layout.separator);
        gsap.set(separator, { autoAlpha: 1 });
        gsap.set(brand, { autoAlpha: 1, y: 0 });
        gsap.set(sidebar, { autoAlpha: 1, x: 0 });
        gsap.set(sidebarItems, { autoAlpha: 1, x: 0, y: 0 });
        gsap.set(sidebarToggleButton, { autoAlpha: 1, x: 0 });
        gsap.set(sidebarToggleIcon, {
          rotation: 0,
          svgOrigin: "22 22",
        });
        gsap.set(contentRegion, { autoAlpha: 1, y: 0 });
        sidebarCollapseTimelineRef.current =
          createSidebarCollapseTimeline(layout);
        sidebarCollapseTimelineRef.current.pause(
          isSidebarCollapsedRef.current ? 1 : 0,
        );
        root.setAttribute("data-main-window-stage", "settled");
      };

      const handleResize = () => {
        renderSettledLayout();
        if (!isSidebarCollapsedRef.current) setSidebarGraphFrozen(false);
      };

      renderSettledLayout();
      window.addEventListener("resize", handleResize);

      return () => {
        window.removeEventListener("resize", handleResize);
        sidebarCollapseTimelineRef.current?.kill();
        sidebarCollapseTimelineRef.current = null;
        contentSwapTimelineRef.current?.kill();
        gsap.killTweensOf([
          brand,
          separator,
          topSurface,
          mainSurface,
          sidebar,
          sidebarToggleButton,
          sidebarToggleIcon,
          contentRegion,
          ...sidebarItems,
        ]);
      };
    },
    { dependencies: [setSidebarGraphFrozen], scope: rootRef },
  );

  useGSAP(
    () => {
      const pageShell = contentPageRef.current;

      if (!pageShell) {
        return;
      }

      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      if (prefersReducedMotion) {
        gsap.set(pageShell, {
          autoAlpha: 1,
          pointerEvents: "auto",
          y: 0,
        });
        return;
      }

      const timeline = gsap.timeline({
        defaults: { ease: LINE_DRAW_EASE },
        onComplete: () => {
          restoreContentPageShell(pageShell);
        },
        onInterrupt: () => {
          restoreContentPageShell(pageShell);
        },
      });

      timeline
        .fromTo(
          pageShell,
          {
            autoAlpha: 0,
            y: 10,
          },
          {
            autoAlpha: 1,
            duration: 0.38,
            y: 0,
          },
        )
        .set(pageShell, { pointerEvents: "auto" });

      return () => {
        timeline.kill();
        restoreContentPageShell(pageShell);
      };
    },
    { dependencies: [renderedNavKey], scope: rootRef },
  );

  return (
    <main
      ref={rootRef}
      className="main-window"
      data-main-window-stage="intro"
      data-sidebar-collapsed={isSidebarCollapsed}
      data-sidebar-graph-frozen={isSidebarGraphFrozen}
      aria-label="STG-NF 工作台"
    >
      <svg className="main-window-svg" aria-hidden="true" focusable="false">
        <rect
          ref={topSurfaceRef}
          className="main-window-surface"
          x={0}
          y={0}
          width={0}
          height={0}
        />
        <rect
          ref={mainSurfaceRef}
          className="main-window-surface"
          x={0}
          y={0}
          width={0}
          height={0}
        />
        <rect
          ref={separatorRef}
          className="main-window-separator"
          x={0}
          y={0}
          width={0}
          height={0}
          shapeRendering="crispEdges"
        />
        <text ref={brandRef} className="main-window-brand-word">
          STG-NF<tspan className="main-window-brand-name" dx="0.72em">人体姿态异常检测</tspan>
        </text>
      </svg>
      <button className="local-nav" onClick={onExit}>
        返回首页 ↗
      </button>
      <MainLineSidebar
        activeKey={activeNavKey}
        id="main-line-sidebar"
        isCollapsed={isSidebarCollapsed}
        items={MAIN_NAV_ITEMS}
        onSelect={(item) => handleMainNavSelect(item.key as MainNavKey)}
      />
      <MainSidebarToggleButton
        controlsId="main-line-sidebar"
        isCollapsed={isSidebarCollapsed}
        onToggle={handleSidebarToggle}
      />
      <EvaluationWorkspaceProvider navigate={handleMainNavSelect}>
        <section className="main-content-region">
          <div
            key={renderedNavKey}
            ref={contentPageRef}
            className="main-content-page-shell"
          >
            <Workspace page={renderedNavKey} />
          </div>
        </section>
      </EvaluationWorkspaceProvider>
    </main>
  );
}
