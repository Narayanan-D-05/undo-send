import { useEffect, useRef, useState } from "react";

import { createScene, type SceneState } from "./scene.js";

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The 3D rail. */
export function Rail({ state, label }: { state: SceneState; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const latest = useRef(state);
  const [failed, setFailed] = useState(false);
  latest.current = state;

  useEffect(() => {
    try {
      scene.current = createScene(
        host.current!,
        { paper: token("--paper"), ink: token("--ink"), accent: token("--accent") },
        latest.current,
      );
    } catch {
      setFailed(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => scene.current?.set(state), [state]);

  return (
    <div className="rail" ref={host} role="img" aria-label={label}>
      {failed && <p className="rail-fallback">{label}</p>}
    </div>
  );
}
