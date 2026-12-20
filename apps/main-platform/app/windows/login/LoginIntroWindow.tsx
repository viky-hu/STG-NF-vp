"use client";

import { useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { LINE_DRAW_EASE } from "../shared/animation";
import { createLoginBandMotionController } from "./login-band-motion-controller";

gsap.registerPlugin(useGSAP);

type AgentEntryStage = "idle" | "loading" | "done";
const SYSTEM_TITLE_PRIMARY = "人体姿态异常检测";
const SYSTEM_TITLE_SECONDARY = "时空图归一化流可视化系统";
const BRAND_WORD = "STG-NF";
const INFO_COPY_LINES = [
  "从视频中提取人体关键点，追踪每一条运动轨迹。",
  "通过时空图归一化流估计姿态序列的似然，",
  "在时间轴上回看模型标记的可疑画面。",
] as const;
const MICRO_COPY = "POSE ESTIMATION / TEMPORAL GRAPH / NORMALIZING FLOW";

interface LoginIntroWindowProps {
  onEntryCovered: () => void;
  onAgentEntryComplete: () => void;
}

export function LoginIntroWindow({ onEntryCovered, onAgentEntryComplete }: LoginIntroWindowProps) {
  const [agentEntryStage, setAgentEntryStage] = useState<AgentEntryStage>("idle");
  const agentEntryStageRef = useRef<AgentEntryStage>("idle");
  const beginEntryRef = useRef<() => void>(() => undefined);
  const pageRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const bandRef = useRef<SVGRectElement>(null);
  const bandClipRef = useRef<SVGRectElement>(null);
  const topRuleRef = useRef<SVGLineElement>(null);
  const topRuleInvertedRef = useRef<SVGLineElement>(null);
  const brandRef = useRef<SVGTextElement>(null);
  const invertedBrandRef = useRef<SVGTextElement>(null);
  const titlePrimaryRef = useRef<SVGTextElement>(null);
  const titleSecondaryRef = useRef<SVGTextElement>(null);
  const invertedTitlePrimaryRef = useRef<SVGTextElement>(null);
  const invertedTitleSecondaryRef = useRef<SVGTextElement>(null);
  const infoLineOneRef = useRef<SVGTextElement>(null);
  const infoLineTwoRef = useRef<SVGTextElement>(null);
  const infoLineThreeRef = useRef<SVGTextElement>(null);
  const invertedInfoLineOneRef = useRef<SVGTextElement>(null);
  const invertedInfoLineTwoRef = useRef<SVGTextElement>(null);
  const invertedInfoLineThreeRef = useRef<SVGTextElement>(null);
  const microCopyRef = useRef<SVGTextElement>(null);
  const invertedMicroCopyRef = useRef<SVGTextElement>(null);
  const ctaLeftBracketRef = useRef<SVGTextElement>(null);
  const ctaPrimaryRef = useRef<SVGTextElement>(null);
  const ctaSecondaryRef = useRef<SVGTextElement>(null);
  const ctaRightBracketRef = useRef<SVGTextElement>(null);
  const invertedCtaLeftBracketRef = useRef<SVGTextElement>(null);
  const invertedCtaPrimaryRef = useRef<SVGTextElement>(null);
  const invertedCtaSecondaryRef = useRef<SVGTextElement>(null);
  const invertedCtaRightBracketRef = useRef<SVGTextElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastXRef = useRef<number | null>(null);
  useGSAP(
    (_, contextSafe) => {
      const page = pageRef.current;
      const cta = ctaRef.current;
      const band = bandRef.current;
      const bandClip = bandClipRef.current;
      const topRule = topRuleRef.current;
      const topRuleInverted = topRuleInvertedRef.current;

      const titleNodes = [
        [titlePrimaryRef.current, titleSecondaryRef.current],
        [invertedTitlePrimaryRef.current, invertedTitleSecondaryRef.current],
      ];
      const infoNodes = [
        [infoLineOneRef.current, infoLineTwoRef.current, infoLineThreeRef.current],
        [
          invertedInfoLineOneRef.current,
          invertedInfoLineTwoRef.current,
          invertedInfoLineThreeRef.current,
        ],
      ];
      const brandNodes = [brandRef.current, invertedBrandRef.current];
      const microNodes = [microCopyRef.current, invertedMicroCopyRef.current];
      const ctaNodes = [
        [
          ctaLeftBracketRef.current,
          ctaPrimaryRef.current,
          ctaSecondaryRef.current,
          ctaRightBracketRef.current,
        ],
        [
          invertedCtaLeftBracketRef.current,
          invertedCtaPrimaryRef.current,
          invertedCtaSecondaryRef.current,
          invertedCtaRightBracketRef.current,
        ],
      ];
      if (!page || !cta || !band || !bandClip || !topRule || !topRuleInverted) return;

      const withContextSafe = <T extends (...args: never[]) => void>(callback: T) =>
        contextSafe ? contextSafe(callback) : callback;

      const setAgentEntryStageValue = (stage: AgentEntryStage) => {
        agentEntryStageRef.current = stage;
        setAgentEntryStage(stage);
        page.setAttribute("data-agent-entry-stage", stage);
      };

      const devicePixelRatio = window.devicePixelRatio || 1;
      const lineWidth = 1 / devicePixelRatio;
      const snapToDevicePixel = (value: number) =>
        Math.round(value * devicePixelRatio) / devicePixelRatio;
      const clamp = (value: number, min: number, max: number) =>
        Math.min(Math.max(value, min), max);
      const clampX = (value: number) => clamp(value, 0, window.innerWidth);
      const getExpandedWidth = () =>
        snapToDevicePixel(Math.min(Math.max(window.innerWidth * 0.074, 72), 122));
      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const initialX = snapToDevicePixel(window.innerWidth * 0.5);
      const visualState = {
        centerX: initialX,
        width: lineWidth,
      };
      let loadingTimeline: gsap.core.Timeline | null = null;
      let syncEntryBand: (() => void) | null = null;
      let active = true;
      const isIdle = () => agentEntryStageRef.current === "idle";

      const renderBand = () => {
        const width = snapToDevicePixel(visualState.width);
        const x = snapToDevicePixel(clampX(visualState.centerX) - width / 2);

        band.setAttribute("x", String(x));
        band.setAttribute("y", "0");
        band.setAttribute("width", String(width));
        band.setAttribute("height", String(window.innerHeight));

        bandClip.setAttribute("x", String(x));
        bandClip.setAttribute("y", "0");
        bandClip.setAttribute("width", String(width));
        bandClip.setAttribute("height", String(window.innerHeight * 2));
      };
      const bandMotion = createLoginBandMotionController({
        visualState,
        render: renderBand,
        createTween: (target, vars) => gsap.to(target, vars as gsap.TweenVars),
      });

      const renderStaticLayout = () => {
        const cm = window.innerWidth / 19;
        const horizontalInset = snapToDevicePixel(cm);
        const titleX = snapToDevicePixel(cm * 1.5);
        const brandX = snapToDevicePixel(titleX - clamp(window.innerWidth * 0.012, 14, 24));
        const ruleY = snapToDevicePixel(cm * 1.5);
        const brandY = snapToDevicePixel(ruleY - clamp(window.innerWidth * 0.022, 24, 42));
        const centerY = snapToDevicePixel(window.innerHeight * 0.5);
        const titleBaselineGap = 136;
        const copyLowerOffset = snapToDevicePixel(cm * 0.5);
        const microLowerOffset = snapToDevicePixel(cm * 0.08);
        const infoStartY = snapToDevicePixel(
          centerY + titleBaselineGap / 2 + clamp(window.innerWidth * 0.07, 96, 138) + copyLowerOffset,
        );
        const infoLineGap = snapToDevicePixel(clamp(window.innerWidth * 0.014, 22, 30));
        const microY = snapToDevicePixel(
          infoStartY + infoLineGap * 2 + clamp(window.innerWidth * 0.03, 36, 56) + microLowerOffset,
        );
        const ctaGap = clamp(window.innerWidth * 0.0085, 8, 14);
        const ctaRightInset = clamp(window.innerWidth * 0.036, 28, 58);
        const ctaBottomInset = clamp(window.innerWidth * 0.032, 24, 54);
        const ctaLineGap = snapToDevicePixel(
          (window.innerWidth <= 720 ? 36 : 46) * 1.18,
        );
        const ctaCenterY = snapToDevicePixel(
          window.innerHeight - ctaBottomInset - ctaLineGap * 0.5,
        );

        for (const line of [topRule, topRuleInverted]) {
          line.setAttribute("x1", String(horizontalInset));
          line.setAttribute(
            "x2",
            String(snapToDevicePixel(window.innerWidth - horizontalInset)),
          );
          line.setAttribute("y1", String(ruleY));
          line.setAttribute("y2", String(ruleY));
        }

        for (const brand of brandNodes) {
          if (!brand) {
            continue;
          }

          brand.setAttribute("x", String(brandX));
          brand.setAttribute("y", String(brandY));
        }

        for (const [primary, secondary] of titleNodes) {
          if (!primary || !secondary) {
            continue;
          }

          primary.setAttribute("x", String(titleX));
          primary.setAttribute(
            "y",
            String(snapToDevicePixel(centerY - titleBaselineGap / 2 - 20)),
          );
          secondary.setAttribute("x", String(titleX));
          secondary.setAttribute(
            "y",
            String(snapToDevicePixel(centerY + titleBaselineGap / 2 - 20)),
          );
        }

        for (const lines of infoNodes) {
          const [lineOne, lineTwo, lineThree] = lines;
          if (!lineOne || !lineTwo || !lineThree) {
            continue;
          }

          lineOne.setAttribute("x", String(titleX));
          lineOne.setAttribute("y", String(infoStartY));
          lineTwo.setAttribute("x", String(titleX));
          lineTwo.setAttribute("y", String(snapToDevicePixel(infoStartY + infoLineGap)));
          lineThree.setAttribute("x", String(titleX));
          lineThree.setAttribute(
            "y",
            String(snapToDevicePixel(infoStartY + infoLineGap * 2)),
          );
        }

        for (const micro of microNodes) {
          if (!micro) {
            continue;
          }

          micro.setAttribute("x", String(titleX));
          micro.setAttribute("y", String(microY));
        }

        for (const [leftBracket, primary, secondary, rightBracket] of ctaNodes) {
          if (!leftBracket || !primary || !secondary || !rightBracket) {
            continue;
          }

          primary.setAttribute("x", "0");
          const primaryY = ctaCenterY - ctaLineGap / 2;
          const secondaryY = ctaCenterY + ctaLineGap / 2;

          primary.setAttribute("y", String(snapToDevicePixel(primaryY)));
          secondary.setAttribute("x", "0");
          secondary.setAttribute("y", String(snapToDevicePixel(secondaryY)));

          const primaryWidth = primary.getComputedTextLength();
          const secondaryWidth = secondary.getComputedTextLength();
          const textBlockWidth = Math.max(primaryWidth, secondaryWidth);

          leftBracket.setAttribute("x", "0");
          rightBracket.setAttribute("x", "0");
          const bracketWidth = Math.max(
            leftBracket.getComputedTextLength(),
            rightBracket.getComputedTextLength(),
          );
          const totalWidth = bracketWidth * 2 + ctaGap * 2 + textBlockWidth;
          const leftEdge = snapToDevicePixel(
            window.innerWidth - ctaRightInset - totalWidth,
          );
          const textCenterX = snapToDevicePixel(
            leftEdge + bracketWidth + ctaGap + textBlockWidth / 2,
          );
          const leftBracketX = snapToDevicePixel(leftEdge + bracketWidth / 2);
          const rightBracketX = snapToDevicePixel(
            window.innerWidth - ctaRightInset - bracketWidth / 2,
          );

          leftBracket.setAttribute("x", String(leftBracketX));
          leftBracket.setAttribute("y", String(ctaCenterY));
          primary.setAttribute("x", String(textCenterX));
          secondary.setAttribute("x", String(textCenterX));
          rightBracket.setAttribute("x", String(rightBracketX));
          rightBracket.setAttribute("y", String(ctaCenterY));
        }

        const ctaBounds = {
          left: Number(ctaLeftBracketRef.current?.getBBox().x ?? 0),
          top: Math.min(
            Number(ctaPrimaryRef.current?.getBBox().y ?? 0),
            Number(ctaLeftBracketRef.current?.getBBox().y ?? 0),
          ),
          right:
            Number(ctaRightBracketRef.current?.getBBox().x ?? 0) +
            Number(ctaRightBracketRef.current?.getBBox().width ?? 0),
          bottom: Math.max(
            Number(ctaSecondaryRef.current?.getBBox().y ?? 0) +
              Number(ctaSecondaryRef.current?.getBBox().height ?? 0),
            Number(ctaLeftBracketRef.current?.getBBox().y ?? 0) +
              Number(ctaLeftBracketRef.current?.getBBox().height ?? 0),
          ),
        };

        cta.style.left = `${snapToDevicePixel(ctaBounds.left - 12)}px`;
        cta.style.top = `${snapToDevicePixel(ctaBounds.top - 10)}px`;
        cta.style.width = `${snapToDevicePixel(ctaBounds.right - ctaBounds.left + 24)}px`;
        cta.style.height = `${snapToDevicePixel(ctaBounds.bottom - ctaBounds.top + 20)}px`;
      };

      const clearIdleTimer = () => {
        if (idleTimerRef.current !== null) {
          window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = null;
        }
      };

      const collapseAtCurrentX = () => {
        if (!isIdle()) {
          clearIdleTimer();
          return;
        }

        bandMotion.collapseToLine({
          centerX: visualState.centerX,
          width: lineWidth,
          duration: prefersReducedMotion ? 0 : 0.32,
          ease: "power3.out",
        });
      };

      const armIdleCollapse = () => {
        clearIdleTimer();
        idleTimerRef.current = window.setTimeout(collapseAtCurrentX, 1000);
      };

      const ctaLeftBrackets = [
        ctaLeftBracketRef.current,
        invertedCtaLeftBracketRef.current,
      ].filter(Boolean) as SVGTextElement[];
      const ctaRightBrackets = [
        ctaRightBracketRef.current,
        invertedCtaRightBracketRef.current,
      ].filter(Boolean) as SVGTextElement[];

      const hoverCtaIn = withContextSafe(() => {
        if (!isIdle() || prefersReducedMotion) {
          return;
        }

        gsap.to(ctaLeftBrackets, {
          x: -5,
          duration: 0.18,
          ease: "power2.out",
          overwrite: true,
        });
        gsap.to(ctaRightBrackets, {
          x: 5,
          duration: 0.18,
          ease: "power2.out",
          overwrite: true,
        });
      });

      const hoverCtaOut = withContextSafe(() => {
        if (prefersReducedMotion) return;
        gsap.to([...ctaLeftBrackets, ...ctaRightBrackets], {
          x: 0,
          duration: 0.16,
          ease: "power2.out",
          overwrite: true,
        });
      });

      const followPointer = (event: PointerEvent) => {
        if (!isIdle()) return;

        const nextX = snapToDevicePixel(clampX(event.clientX));
        lastXRef.current = nextX;
        bandMotion.followPointer({
          centerX: nextX,
          width: getExpandedWidth(),
          duration: prefersReducedMotion ? 0 : 0.42,
          ease: "power3.out",
        });
        armIdleCollapse();
      };

      const leavePage = () => {
        if (!isIdle()) {
          clearIdleTimer();
          return;
        }

        clearIdleTimer();
        collapseAtCurrentX();
      };

      const syncOnResize = () => {
        renderStaticLayout();
        if (syncEntryBand) {
          syncEntryBand();
        } else {
          bandMotion.setImmediate("idle", {
            centerX: clampX(lastXRef.current ?? visualState.centerX),
            width: visualState.width,
          });
        }
      };

      beginEntryRef.current = withContextSafe(() => {
        if (!isIdle()) return;

        clearIdleTimer();
        const left = Number(band.getAttribute("x"));
        const right = left + Number(band.getAttribute("width"));
        const startLeft = clampX(left) / window.innerWidth;
        const startRight = clampX(right) / window.innerWidth;
        bandMotion.setImmediate("scroll", visualState);
        setAgentEntryStageValue("loading");

        const progress = { fill: 0 };
        syncEntryBand = () => {
          const leftEdge = gsap.utils.interpolate(startLeft, 0, progress.fill) * window.innerWidth;
          const rightEdge = gsap.utils.interpolate(startRight, 1, progress.fill) * window.innerWidth;
          visualState.centerX = (leftEdge + rightEdge) / 2;
          visualState.width = rightEdge - leftEdge;
          renderBand();
        };
        const completeEntry = () => {
          setAgentEntryStageValue("done");
          onAgentEntryComplete();
        };

        if (prefersReducedMotion) {
          progress.fill = 1;
          syncEntryBand();
          onEntryCovered();
          completeEntry();
          return;
        }

        syncEntryBand();
        loadingTimeline = gsap.timeline({ onComplete: completeEntry });
        loadingTimeline
          .to(progress, {
            fill: 1,
            duration: 0.65,
            ease: LINE_DRAW_EASE,
            onUpdate: syncEntryBand,
          })
          .to(page.querySelectorAll(".login-hover-band-svg > g"), {
            autoAlpha: 0,
            duration: 0.18,
          }, 0.47)
          .call(onEntryCovered)
          .to(page, { autoAlpha: 0, duration: 0.38, ease: "power2.inOut" });
      });

      page.addEventListener("pointerenter", followPointer);
      page.addEventListener("pointerleave", leavePage);
      page.addEventListener("pointercancel", leavePage);
      window.addEventListener("blur", leavePage);
      window.addEventListener("pointermove", followPointer);
      window.addEventListener("resize", syncOnResize);
      cta.addEventListener("pointerenter", hoverCtaIn);
      cta.addEventListener("pointerleave", hoverCtaOut);
      cta.addEventListener("focus", hoverCtaIn);
      cta.addEventListener("blur", hoverCtaOut);

      renderStaticLayout();
      renderBand();
      void document.fonts.ready.then(() => {
        if (active) renderStaticLayout();
      });

      return () => {
        active = false;
        beginEntryRef.current = () => undefined;
        clearIdleTimer();
        page.removeEventListener("pointerenter", followPointer);
        page.removeEventListener("pointerleave", leavePage);
        page.removeEventListener("pointercancel", leavePage);
        window.removeEventListener("blur", leavePage);
        window.removeEventListener("pointermove", followPointer);
        window.removeEventListener("resize", syncOnResize);
        cta.removeEventListener("pointerenter", hoverCtaIn);
        cta.removeEventListener("pointerleave", hoverCtaOut);
        cta.removeEventListener("focus", hoverCtaIn);
        cta.removeEventListener("blur", hoverCtaOut);
        loadingTimeline?.kill();
        bandMotion.destroy();
        gsap.killTweensOf([...ctaLeftBrackets, ...ctaRightBrackets]);
      };
    },
    { scope: pageRef },
  );

  return (
    <main
      ref={pageRef}
      className="login-placeholder-page"
      data-agent-entry-stage={agentEntryStage}
    >
      <svg className="login-hover-band-svg" aria-hidden="true">
        <defs>
          <clipPath id="login-band-text-clip" clipPathUnits="userSpaceOnUse">
            <rect
              ref={bandClipRef}
              x={0}
              y={0}
              width={1}
              height="100%"
              shapeRendering="crispEdges"
            />
          </clipPath>
        </defs>

        <g>
          <line
            ref={topRuleRef}
            className="login-placeholder-top-rule"
            x1={0}
            x2={0}
            y1={0}
            y2={0}
          />

          <g className="login-brand-mark">
            <text ref={brandRef} className="login-brand-mark-word">
              {BRAND_WORD}
            </text>
          </g>

          <g className="login-system-title">
            <text ref={titlePrimaryRef} className="login-system-title-line">
              {SYSTEM_TITLE_PRIMARY}
            </text>
            <text ref={titleSecondaryRef} className="login-system-title-line">
              {SYSTEM_TITLE_SECONDARY}
            </text>
          </g>

          <g className="login-support-copy">
            <text ref={infoLineOneRef} className="login-support-copy-line">
              {INFO_COPY_LINES[0]}
            </text>
            <text ref={infoLineTwoRef} className="login-support-copy-line">
              {INFO_COPY_LINES[1]}
            </text>
            <text ref={infoLineThreeRef} className="login-support-copy-line">
              {INFO_COPY_LINES[2]}
            </text>
          </g>

          <g className="login-micro-copy">
            <text ref={microCopyRef} className="login-micro-copy-line">
              {MICRO_COPY}
            </text>
          </g>

          <g className="login-cta-title">
            <text ref={ctaLeftBracketRef} className="login-cta-bracket">
              [
            </text>
            <text ref={ctaPrimaryRef} className="login-cta-line">
              本地
            </text>
            <text ref={ctaSecondaryRef} className="login-cta-line">
              检测
            </text>
            <text ref={ctaRightBracketRef} className="login-cta-bracket">
              ]
            </text>
          </g>


        </g>

        <rect
          ref={bandRef}
          className="login-hover-band"
          x={0}
          y={0}
          width={1}
          height="100%"
          shapeRendering="crispEdges"
        />

        <g>
          <line
            ref={topRuleInvertedRef}
            className="login-placeholder-top-rule is-inverted"
            clipPath="url(#login-band-text-clip)"
            x1={0}
            x2={0}
            y1={0}
            y2={0}
          />

          <g className="login-brand-mark is-inverted" clipPath="url(#login-band-text-clip)">
            <text ref={invertedBrandRef} className="login-brand-mark-word">
              {BRAND_WORD}
            </text>
          </g>

          <g className="login-system-title is-inverted" clipPath="url(#login-band-text-clip)">
            <text ref={invertedTitlePrimaryRef} className="login-system-title-line">
              {SYSTEM_TITLE_PRIMARY}
            </text>
            <text ref={invertedTitleSecondaryRef} className="login-system-title-line">
              {SYSTEM_TITLE_SECONDARY}
            </text>
          </g>

          <g className="login-support-copy is-inverted" clipPath="url(#login-band-text-clip)">
            <text ref={invertedInfoLineOneRef} className="login-support-copy-line">
              {INFO_COPY_LINES[0]}
            </text>
            <text ref={invertedInfoLineTwoRef} className="login-support-copy-line">
              {INFO_COPY_LINES[1]}
            </text>
            <text ref={invertedInfoLineThreeRef} className="login-support-copy-line">
              {INFO_COPY_LINES[2]}
            </text>
          </g>

          <g className="login-micro-copy is-inverted" clipPath="url(#login-band-text-clip)">
            <text ref={invertedMicroCopyRef} className="login-micro-copy-line">
              {MICRO_COPY}
            </text>
          </g>

          <g className="login-cta-title is-inverted" clipPath="url(#login-band-text-clip)">
            <text ref={invertedCtaLeftBracketRef} className="login-cta-bracket">
              [
            </text>
            <text ref={invertedCtaPrimaryRef} className="login-cta-line">
              本地
            </text>
            <text ref={invertedCtaSecondaryRef} className="login-cta-line">
              检测
            </text>
            <text ref={invertedCtaRightBracketRef} className="login-cta-bracket">
              ]
            </text>
          </g>

        </g>
      </svg>

      <button
        ref={ctaRef}
        type="button"
        className="login-placeholder-hitarea"
        aria-label="本地检测"
        disabled={agentEntryStage !== "idle"}
        onClick={() => beginEntryRef.current()}
      />

    </main>
  );
}
