"use client";
import { useEffect, useState } from "react";
import { LoginIntroWindow } from "./windows/login/LoginIntroWindow";
import { MainWindow, type MainNavKey } from "./windows/main/MainWindow";
import { prefetchClips } from "./windows/main/evaluation/EvaluationWorkspaceProvider";
export default function Page() {
  const [initial, setInitial] = useState<MainNavKey | null>(null);
  const [showIntro, setShowIntro] = useState(true);
  useEffect(() => {
    if (!initial) prefetchClips();
  }, [initial]);
  return (
    <>
      {initial && (
        <div inert={showIntro}>
          <MainWindow
            initial={initial}
            onExit={() => {
              setInitial(null);
              setShowIntro(true);
            }}
          />
        </div>
      )}
      {showIntro && (
        <LoginIntroWindow
          onEntryCovered={() => setInitial("run")}
          onAgentEntryComplete={() => setShowIntro(false)}
        />
      )}
    </>
  );
}
