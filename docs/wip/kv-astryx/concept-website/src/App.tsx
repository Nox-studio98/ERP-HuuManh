import type React from "react";
import { useEffect, useState } from "react";
import { pages } from "./registry";
export function App() {
  const [h, setH] = useState(location.hash.slice(1) || "muc-luc");
  useEffect(() => {
    const f = () => { setH(location.hash.slice(1) || "muc-luc"); window.scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const P: React.ComponentType = pages[h]?.C ?? pages["404"].C;
  return <P />;
}
