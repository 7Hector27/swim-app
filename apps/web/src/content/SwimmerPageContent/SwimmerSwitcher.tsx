"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ParentSwimmer } from "@swim-app/shared";
import styles from "./SwimmerPageContent.module.css";
import type { SwimmerTab } from "./TabList";

interface SwimmerSwitcherProps {
  current: ParentSwimmer;
  siblings: ParentSwimmer[];
  activeTab: SwimmerTab;
}

// Listbox-pattern switcher. Hidden entirely when there's only one swimmer
// in the household (see the caller — the whole button doesn't render).
// Keyboard: Enter / Space / ArrowDown / ArrowUp open the listbox; Escape
// closes and returns focus to the button; ArrowUp/Down move selection;
// Enter navigates.
export default function SwimmerSwitcher({
  current,
  siblings,
  activeTab,
}: SwimmerSwitcherProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const options = [current, ...siblings];

  // The list takes focus as it opens so the arrows, Enter and Escape reach it.
  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onDocClick(event: MouseEvent): void {
      if (
        listRef.current &&
        !listRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  function activateOption(index: number): void {
    const option = options[index];
    if (!option) return;
    setOpen(false);
    if (option.id === current.id) {
      buttonRef.current?.focus();
      return;
    }
    const query = activeTab === "overview" ? "" : `?tab=${activeTab}`;
    router.push(`/dashboard/swimmers/${option.id}${query}`);
  }

  function onButtonKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
  ): void {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      setOpen(true);
      setHighlighted(0);
    }
  }

  function onListKeyDown(event: React.KeyboardEvent<HTMLUListElement>): void {
    switch (event.key) {
      case "Escape":
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
        break;
      case "ArrowDown":
        event.preventDefault();
        setHighlighted((index) => (index + 1) % options.length);
        break;
      case "ArrowUp":
        event.preventDefault();
        setHighlighted(
          (index) => (index - 1 + options.length) % options.length,
        );
        break;
      case "Home":
        event.preventDefault();
        setHighlighted(0);
        break;
      case "End":
        event.preventDefault();
        setHighlighted(options.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        activateOption(highlighted);
        break;
    }
  }

  return (
    <div className="relative">
      <h1 className="m-0 font-heading text-4xl tablet:text-5xl leading-[1.1]">
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`${current.firstName} ${current.lastName}, switch swimmer`}
          // Keeps focus in the open list, so pressing the button doesn't close it
          // just before the click opens it again.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) buttonRef.current?.focus();
            setOpen(!open);
          }}
          onKeyDown={onButtonKeyDown}
          className="inline-flex items-center gap-2 rounded-xl min-h-11 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-on-section focus-visible:ring-offset-2 focus-visible:ring-offset-section"
          style={{
            background: "transparent",
            border: 0,
            padding: 0,
            color: "inherit",
          }}
        >
          <span>
            {current.firstName} {current.lastName}
          </span>
          <span
            aria-hidden="true"
            className="flex-none w-[30px] h-[30px] rounded-full bg-card text-text-on-section flex items-center justify-center"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>
      </h1>

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Swimmers"
          aria-activedescendant={
            options[highlighted]
              ? `swimmer-option-${options[highlighted]!.id}`
              : undefined
          }
          onKeyDown={onListKeyDown}
          onBlur={() => setOpen(false)}
          tabIndex={-1}
          className="absolute outline-none left-0 top-full mt-2 min-w-[240px] rounded-card bg-surface-raised border border-border shadow-lg z-20 py-1"
        >
          {options.map((option, index) => {
            const isCurrent = option.id === current.id;
            const isHighlighted = highlighted === index;
            return (
              <li
                key={option.id}
                id={`swimmer-option-${option.id}`}
                role="option"
                aria-selected={isCurrent}
                onMouseEnter={() => setHighlighted(index)}
                onClick={() => activateOption(index)}
                className={`flex items-center gap-3 px-4 min-h-11 cursor-pointer text-sm font-semibold ${
                  isHighlighted ? "bg-surface-soft" : ""
                } ${isCurrent ? "text-accent" : "text-text"}`}
              >
                <span className="flex-1 truncate">
                  {option.firstName} {option.lastName}
                </span>
                {isCurrent && (
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
