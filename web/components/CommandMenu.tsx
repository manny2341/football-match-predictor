"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownLeft, MoonStar, Compass, LifeBuoy, Search, Sun } from "lucide-react";
import { ROUTES } from "@/lib/nav";
import { getInitialTheme, switchTheme } from "@/lib/theme";
import { openGuide } from "@/components/guide/GuideLauncher";
import { Kbd } from "@/components/ui/Kbd";

const OPEN_EVENT = "bankerai:command-menu";

/** Opens the command menu from anywhere, e.g. a search button. */
export function openCommandMenu() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** "g" then a letter jumps straight to a page, as in Gmail or GitHub. The
 *  menu shows each one beside its row, which is how people learn them. */
const GO_KEYS: Record<string, string> = {
  h: ROUTES.home.href,
  p: ROUTES.picks.href,
  m: ROUTES.predict.href,
  a: ROUTES.accumulator.href,
  r: ROUTES.trackRecord.href,
  s: ROUTES.pricing.href,
};
const GO_KEY_FOR: Record<string, string> = Object.fromEntries(
  Object.entries(GO_KEYS).map(([key, href]) => [href, key]),
);

interface Command {
  id: string;
  label: string;
  hint?: string;
  group: "Go to" | "Actions";
  keys?: string[];
  icon?: JSX.Element;
  run: () => void;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * Ctrl/Cmd+K (or "/") opens a searchable list of every page and a few
 * actions. Arrow keys move, Enter runs, Escape closes. It follows the ARIA
 * combobox pattern so a screen reader announces the highlighted row.
 */
export function CommandMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const listId = useId();

  const close = () => {
    setShown(false);
    window.setTimeout(() => { setOpen(false); restoreFocus.current?.focus?.(); }, 150);
  };

  const commands = useMemo<Command[]>(() => {
    const seen = new Set<string>();
    const pages: Command[] = Object.values(ROUTES)
      .filter((r) => (seen.has(r.href) ? false : (seen.add(r.href), true)))
      .map((r) => ({
        id: r.href,
        label: r.label,
        hint: "desc" in r ? r.desc : undefined,
        group: "Go to" as const,
        keys: GO_KEY_FOR[r.href] ? ["G", GO_KEY_FOR[r.href].toUpperCase()] : undefined,
        run: () => router.push(r.href),
      }));
    const next = theme === "dark" ? "light" : "dark";
    const actions: Command[] = [
      {
        id: "theme",
        label: `Switch to ${next} theme`,
        group: "Actions",
        icon: next === "dark" ? <MoonStar size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />,
        run: () => switchTheme(next),
      },
      {
        id: "guide",
        label: "Open the BankerAI Guide",
        hint: "How picks, fair odds and your slip work",
        group: "Actions",
        icon: <Compass size={16} aria-hidden="true" />,
        run: () => openGuide(),
      },
      {
        id: "support",
        label: "Contact support",
        group: "Actions",
        icon: <LifeBuoy size={16} aria-hidden="true" />,
        run: () => window.dispatchEvent(new Event("open-feedback")),
      },
    ];
    return [...pages, ...actions];
  }, [router, theme]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    const words = q.split(/\s+/);
    return commands
      .map((c) => {
        const label = c.label.toLowerCase();
        const text = `${label} ${(c.hint ?? "").toLowerCase()} ${c.id}`;
        if (!words.every((w) => text.includes(w))) return null;
        // Label matches rank above description matches, prefixes above both.
        const score = label.startsWith(q) ? 0 : label.includes(q) ? 1 : 2;
        return { c, score };
      })
      .filter((x): x is { c: Command; score: number } => x !== null)
      .sort((a, b) => a.score - b.score)
      .map((x) => x.c);
  }, [commands, query]);

  // Global shortcuts: Ctrl/Cmd+K and "/" open the menu; "g" then a letter
  // navigates. Never while the reader is typing in a field.
  useEffect(() => {
    let goPending = false;
    let goTimer = 0;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (event.key === "/") {
        event.preventDefault();
        setOpen(true);
        return;
      }
      const key = event.key.toLowerCase();
      if (goPending && GO_KEYS[key]) {
        goPending = false;
        router.push(GO_KEYS[key]);
        return;
      }
      if (key === "g") {
        goPending = true;
        window.clearTimeout(goTimer);
        goTimer = window.setTimeout(() => { goPending = false; }, 1200);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.clearTimeout(goTimer);
    };
  }, [router]);

  useEffect(() => {
    if (!open) return;
    restoreFocus.current = document.activeElement as HTMLElement | null;
    setTheme(getInitialTheme());
    setQuery("");
    setActive(0);
    const frame = requestAnimationFrame(() => { setShown(true); inputRef.current?.focus(); });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => { setActive(0); }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  function run(command: Command | undefined) {
    if (!command) return;
    close();
    command.run();
  }

  function onInputKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(results.length - 1, i + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (event.key === "Home") { event.preventDefault(); setActive(0); }
    else if (event.key === "End") { event.preventDefault(); setActive(results.length - 1); }
    else if (event.key === "Enter") { event.preventDefault(); run(results[active]); }
    else if (event.key === "Escape") { event.preventDefault(); close(); }
  }

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-3 pt-[calc(12vh+env(safe-area-inset-top,0px))]" onClick={close}>
      <div
        className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-150 ${shown ? "opacity-100" : "opacity-0"}`}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search BankerAI"
        onClick={(event) => event.stopPropagation()}
        className={`relative w-full max-w-lg overflow-hidden rounded-ds-xl border border-ds-border-strong bg-ds-raised shadow-2xl transition-[opacity,transform] duration-150 ease-out ${
          shown ? "translate-y-0 scale-100 opacity-100" : "-translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        <div className="flex items-center gap-3 border-b border-ds-border px-4">
          <Search size={18} aria-hidden="true" className="shrink-0 text-ds-muted" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            placeholder="Search pages and actions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKey}
            className="min-h-14 flex-1 bg-transparent text-ds-base text-ds-fg placeholder:text-ds-subtle focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-ds-sm text-ds-muted">Nothing matches &ldquo;{query}&rdquo;.</li>
          )}
          {results.map((c, index) => {
            const heading = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {heading && (
                  <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ds-subtle" aria-hidden="true">
                    {heading}
                  </div>
                )}
                <div
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  onMouseMove={() => setActive(index)}
                  onClick={() => run(c)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-ds-md px-3 py-2 ${
                    index === active ? "bg-ds-hover" : ""
                  }`}
                >
                  {c.icon && <span className="shrink-0 text-ds-muted">{c.icon}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ds-sm font-medium text-ds-fg">{c.label}</span>
                    {c.hint && <span className="block truncate text-ds-xs text-ds-subtle">{c.hint}</span>}
                  </span>
                  {c.keys && (
                    <span className="flex shrink-0 gap-1" aria-label={`Shortcut ${c.keys.join(" then ")}`}>
                      {c.keys.map((k) => <Kbd key={k}>{k}</Kbd>)}
                    </span>
                  )}
                  {index === active && (
                    <CornerDownLeft size={14} aria-hidden="true" className="hidden shrink-0 text-ds-subtle [@media(pointer:fine)]:block" />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden items-center gap-4 border-t border-ds-border px-4 py-2 text-ds-xs text-ds-subtle [@media(pointer:fine)]:flex">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
          <span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span>
          <span className="flex items-center gap-1"><Kbd>G</Kbd> then a letter jumps</span>
        </div>
      </div>
    </div>
  );
}
