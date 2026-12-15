import React from "react";
import { NO_EVIDENCE_MESSAGE } from "../api/agentToolsClient";

function formatHost(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function SourceBadge({ url, label }) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return (
      <span className="rmp-at-pill rmp-at-pill-warn">
        {NO_EVIDENCE_MESSAGE}
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="rmp-at-source-link"
      title={url}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
      <span>{label || formatHost(url)}</span>
    </a>
  );
}

export function StatusPill({ status }) {
  if (status === "ok") {
    return <span className="rmp-at-pill rmp-at-pill-ok">Verified Sources</span>;
  }
  if (status === "unsupported_no_evidence" || status === "partial") {
    return (
      <span className="rmp-at-pill rmp-at-pill-warn">
        {status === "partial" ? "Partial Evidence" : NO_EVIDENCE_MESSAGE}
      </span>
    );
  }
  return <span className="rmp-at-pill rmp-at-pill-error">Error</span>;
}
