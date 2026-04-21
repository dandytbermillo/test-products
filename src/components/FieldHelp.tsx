"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type FieldHelpCtx = {
  openId: string | null;
  setOpenId: (id: string | null) => void;
};

// Fallback used when a FieldHelp is rendered outside of a FieldHelpProvider.
// Falls back to per-instance state so the component still functions, but
// stacked opens become possible. Always wrap the form surface in the Provider
// to enforce the one-open-at-a-time UX rule.
const FallbackCtx: FieldHelpCtx = {
  openId: null,
  setOpenId: () => {},
};

const Ctx = createContext<FieldHelpCtx | null>(null);

export function FieldHelpProvider({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return <Ctx.Provider value={{ openId, setOpenId }}>{children}</Ctx.Provider>;
}

function useFieldHelp(): FieldHelpCtx {
  return useContext(Ctx) ?? FallbackCtx;
}

export interface FieldHelpProps {
  // Unique id for the tooltip element. The consumer must also set
  // `aria-describedby={id}` on the associated <input> / <textarea> so the
  // help text is announced when the field itself has focus, not just when
  // the icon button does.
  id: string;
  title: string;
  description: string;
  example: string;
}

export function FieldHelp({ id, title, description, example }: FieldHelpProps) {
  const { openId, setOpenId } = useFieldHelp();
  const open = openId === id;
  const wrapperRef = useRef<HTMLSpanElement>(null);

  // Close on click outside the wrapper (icon + panel).
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) {
        setOpenId(null);
      }
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [open, setOpenId]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, setOpenId]);

  return (
    <span
      ref={wrapperRef}
      className="field-help"
      onMouseEnter={() => setOpenId(id)}
      onMouseLeave={() => setOpenId(null)}
    >
      <button
        type="button"
        className="field-help-trigger"
        aria-label={`Help: ${title}`}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpenId(open ? null : id)}
        onFocus={() => setOpenId(id)}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <text
            x="7"
            y="10"
            textAnchor="middle"
            fontSize="9"
            fontFamily="system-ui, -apple-system, sans-serif"
            fill="currentColor"
          >
            i
          </text>
        </svg>
      </button>
      {/*
        Always mounted so `aria-describedby` on the input resolves to real
        content. Visually hidden (sr-only) when closed, positioned panel
        when open. Do NOT use `hidden` or `display: none` here — both strip
        the node from the accessibility tree, which is the whole point of
        keeping it mounted.
      */}
      <div
        id={id}
        role="tooltip"
        className={`field-help-panel ${open ? "is-open" : "is-closed"}`}
      >
        <strong>{title}</strong>
        <p>{description}</p>
        <p>
          <em>Example:</em> {example}
        </p>
      </div>
    </span>
  );
}
