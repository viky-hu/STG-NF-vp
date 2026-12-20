"use client";

import { useEffect, useRef } from "react";
import { usePythonSourceHighlighting } from "./usePythonSourceHighlighting";

type SourceSnapshot = {
  fileName: string;
  title: string;
  source: string;
  lineStart: number;
  activeLine: number;
};

export function DefenseSourceViewer({
  source,
  choices,
  selected,
  onSelect,
}: {
  source: SourceSnapshot;
  choices: readonly SourceSnapshot[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const codeRef = useRef<HTMLPreElement>(null);
  const lines = source.source.split("\n");
  const highlighted = usePythonSourceHighlighting(source.source);

  useEffect(() => {
    const pane = codeRef.current;
    const row = pane?.querySelector(".is-active");
    if (!pane || !row) return;

    pane.scrollLeft = 0;
    pane.scrollTop +=
      row.getBoundingClientRect().top -
      pane.getBoundingClientRect().top -
      (pane.clientHeight - row.getBoundingClientRect().height) / 2;
  }, [source]);

  return (
    <section
      className="d1-source-viewer defense-source-viewer"
      aria-label="Python 实现"
    >
      <header className="d1-source-viewer-header">
        <strong>{source.fileName}</strong>
        <span className="d1-source-viewer-stage">L{source.activeLine}</span>
      </header>
      {choices.length > 1 && (
        <div className="defense-source-tabs" aria-label="源码片段">
          {choices.map((item, index) => (
            <button
              key={item.title}
              type="button"
              aria-pressed={index === selected}
              className={index === selected ? "is-active" : ""}
              onClick={() => onSelect(index)}
            >
              {item.title}
            </button>
          ))}
        </div>
      )}
      <pre
        ref={codeRef}
        className="d1-source-code"
        tabIndex={0}
        aria-label={source.title}
      >
        <code>
          {lines.map((line, index) => {
            const lineNumber = source.lineStart + index;
            const html = highlighted?.[index];
            return (
              <span
                key={lineNumber}
                data-source-line={lineNumber}
                className={
                  lineNumber === source.activeLine ? "is-active" : undefined
                }
              >
                <span className="d1-source-line-number">{lineNumber}</span>
                {html === undefined ? (
                  <span>{line || " "}</span>
                ) : (
                  <span dangerouslySetInnerHTML={{ __html: html || " " }} />
                )}
              </span>
            );
          })}
        </code>
      </pre>
    </section>
  );
}
