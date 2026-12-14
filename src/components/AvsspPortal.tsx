"use client";

import { useEffect } from "react";
import { portalHtml } from "@/lib/portalHtml";

export default function AvsspPortal() {
  useEffect(() => {
    const w = window as unknown as { initAvsspPortal?: () => void };
    if (document.getElementById("avssp-portal-script")) {
      if (typeof w.initAvsspPortal === "function") {
        w.initAvsspPortal();
      }
      return;
    }
    const script = document.createElement("script");
    script.id = "avssp-portal-script";
    script.src = "/avssp-portal.js";
    script.async = false;
    document.body.appendChild(script);
  }, []);

  return (
    <div
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: portalHtml }}
    />
  );
}
