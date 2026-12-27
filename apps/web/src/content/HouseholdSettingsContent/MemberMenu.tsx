"use client";

import { useEffect, useRef, useState } from "react";

import type { HouseholdRole } from "@swim-app/shared";

interface Props {
  memberName: string;
  currentRole: Exclude<HouseholdRole, "owner">;
  onSelectRole: (role: Exclude<HouseholdRole, "owner">) => void;
  onMakeOwner: () => void;
  onRemove: () => void;
}

type ItemKey = "manager" | "viewer" | "make-owner" | "remove";

const ITEM_ORDER: ItemKey[] = ["manager", "viewer", "make-owner", "remove"];

export default function MemberMenu({
  memberName,
  currentRole,
  onSelectRole,
  onMakeOwner,
  onRemove,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<ItemKey, HTMLElement | null>>({
    manager: null,
    viewer: null,
    "make-owner": null,
    remove: null,
  });

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  function closeAndReturnFocus() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setIsOpen(true);
      setTimeout(() => itemRefs.current[ITEM_ORDER[0]!]?.focus(), 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setTimeout(
        () => itemRefs.current[ITEM_ORDER[ITEM_ORDER.length - 1]!]?.focus(),
        0,
      );
    }
  }

  function handleMenuKeyDown(event: React.KeyboardEvent) {
    const focused = document.activeElement as HTMLElement | null;
    const currentIndex = ITEM_ORDER.findIndex((key) => itemRefs.current[key] === focused);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = ITEM_ORDER[(currentIndex + 1 + ITEM_ORDER.length) % ITEM_ORDER.length];
      itemRefs.current[next!]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = ITEM_ORDER[(currentIndex - 1 + ITEM_ORDER.length) % ITEM_ORDER.length];
      itemRefs.current[prev!]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      itemRefs.current[ITEM_ORDER[0]!]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      itemRefs.current[ITEM_ORDER[ITEM_ORDER.length - 1]!]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeAndReturnFocus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  function pickRole(role: Exclude<HouseholdRole, "owner">) {
    setIsOpen(false);
    triggerRef.current?.focus();
    onSelectRole(role);
  }

  const itemBase =
    "block w-full text-left px-3.5 py-2.5 rounded-[10px] text-sm font-bold text-text min-h-11 focus:outline-none focus-visible:bg-surface-soft hover:bg-surface-soft";

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Manage ${memberName}`}
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={handleTriggerKeyDown}
        className="flex-none w-11 h-11 flex items-center justify-center rounded-full border border-border text-text-secondary bg-icon-button-background transition-colors hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${memberName}`}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-12 z-20 w-60 p-1.5 rounded-[14px] bg-surface-raised border border-border"
        >
          <div
            id={`${memberName}-role-label`}
            className="px-3.5 pt-2 pb-1 text-[11px] font-extrabold tracking-[0.06em] text-text-secondary"
          >
            ROLE
          </div>
          <div role="group" aria-labelledby={`${memberName}-role-label`}>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={currentRole === "manager"}
              ref={(el) => {
                itemRefs.current.manager = el;
              }}
              onClick={() => pickRole("manager")}
              className={`${itemBase} flex items-center justify-between`}
            >
              <span>Manager</span>
              {currentRole === "manager" && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="text-accent"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
            </button>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={currentRole === "viewer"}
              ref={(el) => {
                itemRefs.current.viewer = el;
              }}
              onClick={() => pickRole("viewer")}
              className={`${itemBase} flex items-center justify-between`}
            >
              <span>Viewer</span>
              {currentRole === "viewer" && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="text-accent"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
            </button>
          </div>

          <div className="h-px my-1.5 mx-2 bg-border" role="separator" />

          <button
            type="button"
            role="menuitem"
            ref={(el) => {
              itemRefs.current["make-owner"] = el;
            }}
            onClick={() => {
              setIsOpen(false);
              triggerRef.current?.focus();
              onMakeOwner();
            }}
            className={itemBase}
          >
            Make owner
            <span className="block mt-0.5 text-xs font-medium text-text-secondary">
              You{"\u2019"}ll become a manager
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            ref={(el) => {
              itemRefs.current.remove = el;
            }}
            onClick={() => {
              setIsOpen(false);
              triggerRef.current?.focus();
              onRemove();
            }}
            className="block w-full text-left px-3.5 py-2.5 rounded-[10px] text-sm font-bold text-danger min-h-11 focus:outline-none focus-visible:bg-surface-soft hover:bg-surface-soft"
          >
            Remove from household
          </button>
        </div>
      )}
    </div>
  );
}
