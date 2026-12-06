"use client";

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, ExternalLink, X } from "lucide-react";
import "./source-evidence.css";

export type SourceArtifact = {
  title: string;
  href?: string;
  publisher?: string;
  period?: string;
  locator?: string;
  note?: string;
};

export type SourceEvidence = {
  title: string;
  kind: "source" | "calculation" | "scenario" | "missing";
  artifacts?: readonly SourceArtifact[];
  note?: string;
};

const kindLabels: Record<SourceEvidence["kind"], string> = {
  source: "Data terbitan",
  calculation: "Hasil perhitungan",
  scenario: "Asumsi skenario",
  missing: "Bukti belum tersedia",
};

export function evidenceHref(href: string | undefined) {
  if (!href) return undefined;
  if (/^\/(?![/\\])/.test(href) || href.startsWith("#")) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url.href : undefined;
  } catch { return undefined; }
}

export function EvidenceSheet({evidence, onClose, restoreFocus}: {
  evidence: SourceEvidence; onClose: () => void; restoreFocus?: HTMLElement | SVGElement;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    closeButton.current?.focus();
  }, []);

  function closed() {
    onClose();
    if (restoreFocus?.isConnected) restoreFocus.focus({preventScroll: true});
  }

  if (typeof document === "undefined") return null;
  return createPortal(<dialog ref={dialog} className="source-evidence-sheet" aria-labelledby={titleId}
    onClose={closed} onKeyDown={event => {if (event.key === "Escape") event.stopPropagation();}}
    onClick={event => {
      event.stopPropagation();
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}>
    <div className="source-evidence-body">
      <header className="source-evidence-heading">
        <h2 id={titleId}>Sumber dan dasar angka</h2>
        <button ref={closeButton} type="button" aria-label="Tutup panel sumber" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true"/></button>
      </header>
      <p className="source-evidence-kind" data-kind={evidence.kind}>{kindLabels[evidence.kind]}</p>
      <h3>{evidence.title}</h3>
      {evidence.note && <p>{evidence.note}</p>}
      {!!evidence.artifacts?.length && <ul className="source-evidence-artifacts">
        {evidence.artifacts.map((artifact, index) => {
          const href = evidenceHref(artifact.href);
          const external = href?.startsWith("https:");
          const context = [artifact.publisher, artifact.period].filter(Boolean).join(" · ");
          return <li key={`${artifact.title}-${index}`}>
            {href ? <a href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined}>
              {artifact.title}{external && <ExternalLink size={14} aria-hidden="true"/>}
            </a> : <strong>{artifact.title}</strong>}
            {context && <small>{context}</small>}
            {artifact.locator && <small>{artifact.locator}</small>}
            {artifact.note && <p>{artifact.note}</p>}
          </li>;
        })}
      </ul>}
    </div>
  </dialog>, document.body);
}

export function EvidenceValue({evidence, children, className}: {
  evidence: SourceEvidence; children: ReactNode; className?: string;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement>();
  const description = `Sumber ${evidence.title}`;
  return <>
    <button type="button" className={["source-evidence-value", className].filter(Boolean).join(" ")} aria-haspopup="dialog"
      aria-description={description} title={description} onClick={event => setTrigger(event.currentTarget)}>{children}</button>
    {trigger && <EvidenceSheet evidence={evidence} onClose={() => setTrigger(undefined)} restoreFocus={trigger}/>}
  </>;
}

export function EvidenceRegion({evidence, children, className, label = "Lihat sumber"}: {
  evidence: SourceEvidence; children: ReactNode; className?: string; label?: string;
}) {
  const [trigger, setTrigger] = useState<HTMLElement>();
  const button = useRef<HTMLButtonElement>(null);

  function openFromRegion(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("button, a, input, label, select, summary, [role='button'], [data-source-ignore]")) return;
    if (button.current) setTrigger(button.current);
  }

  return <div className={["source-evidence-region", className].filter(Boolean).join(" ")} onClick={openFromRegion}>
    <button ref={button} type="button" className="source-evidence-region-button" aria-haspopup="dialog"
      aria-description={`Sumber ${evidence.title}`} title={`Sumber ${evidence.title}`}
      onClick={event => setTrigger(event.currentTarget)}><BookOpen size={14} aria-hidden="true"/> {label}</button>
    {children}
    {trigger && <EvidenceSheet evidence={evidence} onClose={() => setTrigger(undefined)} restoreFocus={trigger}/>}
  </div>;
}
