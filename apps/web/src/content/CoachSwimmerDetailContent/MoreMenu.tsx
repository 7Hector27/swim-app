"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { SwimmerIcon } from "./icons";
import styles from "./MoreMenu.module.css";
import { swimmerTabHref } from "./swimmerTabs";

interface MoreMenuProps {
  swimmerId: string;
  householdId: string | null;
}

export default function MoreMenu({ swimmerId, householdId }: MoreMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  const items = [
    { label: "Add a meet time", href: `${swimmerTabHref(swimmerId, "times")}&add=1` },
    { label: "Write a note", href: swimmerTabHref(swimmerId, "notes") },
    ...(householdId !== null
      ? [{ label: "Open family", href: `/coach/families/${householdId}` }]
      : []),
  ];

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
        aria-label="More actions"
        onClick={() => setIsOpen((open) => !open)}
        className="flex h-12 w-12 items-center justify-center rounded-full border border-divider-section text-text-on-section transition-transform duration-150 ease-out active:scale-[0.97]"
      >
        <SwimmerIcon name="more" size={18} />
      </button>
      {isOpen && (
        <div
          role="menu"
          aria-label="More actions"
          onKeyDown={handleMenuKeyDown}
          className={`${styles.menu} absolute right-0 bottom-full z-20 mb-2 w-52 rounded-card border border-divider-section bg-card py-1 text-text-on-section tablet:right-auto tablet:left-0`}
        >
          {items.map((item, index) => (
            <Link
              key={item.href}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              href={item.href}
              role="menuitem"
              tabIndex={-1}
              onClick={() => setIsOpen(false)}
              className="flex min-h-11 items-center px-4 text-sm font-semibold text-text-on-section no-underline hover:bg-section-item-hover"
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
