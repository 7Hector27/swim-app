"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import SwimmerIcon from "./SwimmerIcon";
import styles from "./ActionMenu.module.css";

export type ActionMenuItem =
  | { label: string; href: string }
  | { label: string; onSelect: () => void; isDanger?: boolean };

interface ActionMenuProps {
  label: string;
  items: ActionMenuItem[];
  // "section" opens upward on the navy header, "page" opens down on the page.
  surface: "section" | "page";
}

const SURFACES = {
  section: {
    trigger: "h-12 w-12 border border-divider-section text-text-on-section",
    menu: "right-0 bottom-full mb-2 border-divider-section bg-card text-text-on-section tablet:right-auto tablet:left-0",
    item: "text-text-on-section hover:bg-section-item-hover",
  },
  page: {
    trigger: "h-11 w-11 text-text-secondary hover:text-heading",
    menu: "top-full right-0 border-border bg-surface-raised text-text",
    item: "text-text hover:bg-surface-soft",
  },
};

export default function ActionMenu({ label, items, surface }: ActionMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const tones = SURFACES[surface];

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[0]?.focus();
    function closeOnOutsidePress(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [isOpen]);

  function handleMenuKeyDown(event: KeyboardEvent) {
    const currentIndex = itemRefs.current.findIndex((item) => item === document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      itemRefs.current[(currentIndex + step + items.length) % items.length]?.focus();
    } else if (event.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  return (
    <div ref={wrapperRef} className="relative flex-none">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={label}
        onClick={() => setIsOpen((open) => !open)}
        className={`${tones.trigger} flex items-center justify-center rounded-full transition-transform duration-150 ease-out active:scale-[0.97]`}
      >
        <SwimmerIcon name="more" size={18} />
      </button>
      {isOpen && (
        <div
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKeyDown}
          className={`${styles.menu} ${surface === "page" ? styles.opensDown : ""} ${tones.menu} absolute z-20 w-52 rounded-card border py-1`}
        >
          {items.map((item, index) => {
            const itemProps = {
              ref: (element: HTMLElement | null) => {
                itemRefs.current[index] = element;
              },
              role: "menuitem",
              tabIndex: -1,
            };
            const className = `${tones.item} flex min-h-11 w-full items-center px-4 text-left text-sm font-semibold no-underline`;
            return "href" in item ? (
              <Link
                key={item.label}
                {...itemProps}
                href={item.href}
                onClick={() => setIsOpen(false)}
                className={className}
              >
                {item.label}
              </Link>
            ) : (
              <button
                key={item.label}
                {...itemProps}
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  item.onSelect();
                }}
                className={`${className} ${item.isDanger ? "text-danger" : ""}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
