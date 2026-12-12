import { useEffect, useRef, useState } from "react";

import { createScene, type SceneState } from "./scene.js";

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The 3D rail. `tint` is a CSS variable naming the colour behind it. */
export function Rail({ state, tint = "--paper", label }: { state: SceneState; tint?: string; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const latest = useRef(state);
  const [failed, setFailed] = useState(false);
  latest.current = state;

  useEffect(() => {
    try {
      scene.current = createScene(
        host.current!,
        { paper: token(tint), ink: token("--ink"), accent: token("--accent") },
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

  useEffect(() => scene.current?.tint(token(tint)), [tint]);

  useEffect(() => scene.current?.set(state), [state]);

  return (
    <div className="rail" ref={host} role="img" aria-label={label}>
      {failed && <p className="rail-fallback">{label}</p>}
    </div>
  );
}
