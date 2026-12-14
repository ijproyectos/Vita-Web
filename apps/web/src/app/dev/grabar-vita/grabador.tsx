"use client";

import { useEffect, useState } from "react";
import { VitaAvatar } from "@/components/vita/vita-avatar";

export function Grabador() {
  const [montar, setMontar] = useState(false);
  useEffect(() => {
    (window as unknown as { __montar: () => void }).__montar = () => setMontar(true);
  }, []);
  return (
    <div style={{ padding: 0, background: "transparent" }}>
      {montar && <VitaAvatar size={220} estado="happy" interactivo />}
    </div>
  );
}
