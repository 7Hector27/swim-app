"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { useSession } from "@/components/Providers";
import { logout } from "@/lib/logout";
import styles from "./ProfileMenu.module.css";

interface MenuItem {
  label: string;
  href: string;
}

// The Leaderboards entries are filtered out by `ProfileMenu` when no board
// qualifies — the layout fans the `hasAnyBoard` flag down from the root.
const PARENT_MENU_ITEMS: MenuItem[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Leaderboards", href: "/leaderboard" },
  { label: "Household", href: "/household" },
  { label: "Account settings", href: "/account" },
];

const COACH_MENU_ITEMS: MenuItem[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Account settings", href: "/account" },
];

function ChevronDown({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
    >
      <path
        d="M3 5l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface ProfileMenuProps {
  // Hide the Leaderboards link when no public board qualifies. Optional —
  // SiteNav (signed-out) and places that don't surface a Leaderboards entry
  // can omit it; it defaults to `true` so pre-existing callers see the same
  // behaviour they did before. Parent + coach nav always pass the real value.
  hasAnyBoard?: boolean;
}

export default function ProfileMenu({ hasAnyBoard = true }: ProfileMenuProps) {
  const { role, userName } = useSession();
  const baseItems = role === "coach" ? COACH_MENU_ITEMS : PARENT_MENU_ITEMS;
  const menuItems = baseItems.filter((item) => hasAnyBoard || item.href !== "/leaderboard");
  const [isOpen, setIsOpen] = useState(false);

  // Coach trigger reads as "Coach <firstName>" with an initials chip —
  // the dash4 mock pattern. Parent trigger stays "My account" so the
  // generic menu reads the same across public/private surfaces. If the
  // session's name is missing, fall back to the generic label so the
  // trigger is still identifiable.
  const coachDisplay = (() => {
    if (role !== "coach") return null;
    if (userName === null || userName.trim() === "") return null;
    const firstName = userName.trim().split(/\s+/)[0] ?? userName.trim();
    const initials = userName
      .trim()
      .split(/\s+/)
      .map((part) => part.charAt(0).toUpperCase())
      .join("")
      .slice(0, 2);
    return { label: `Coach ${firstName}`, initials };
  })();
  const triggerAriaLabel = coachDisplay ? `Account menu for ${coachDisplay.label}` : "My account";
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const pathname = usePathname();

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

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

  function handleTriggerKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setIsOpen(true);
      setTimeout(() => itemRefs.current[0]?.focus(), 0);
    }
    // After a mouse click the menu is open but focus is still on the trigger.
    if (event.key === "Escape") setIsOpen(false);
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setTimeout(
        () => itemRefs.current[itemRefs.current.length - 1]?.focus(),
        0,
      );
    }
  }

  function handleMenuKeyDown(event: React.KeyboardEvent) {
    const items = itemRefs.current.filter((el): el is HTMLElement => el !== null);
    const focused = document.activeElement as HTMLElement;
    const currentIndex = items.indexOf(focused);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = items[(currentIndex + 1) % items.length];
      next?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = items[(currentIndex - 1 + items.length) % items.length];
      prev?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  function handleItemClick() {
    setIsOpen(false);
  }

  const itemClass =
    "w-full text-left flex items-center px-4 h-11 text-sm font-semibold text-text-on-section hover:bg-white/5 transition-colors duration-100 focus-visible:outline-none focus-visible:bg-white/10";

  return (
    <div className="relative">
      {/* Mounted outside the dropdown so the form stays connected when the menu closes */}
      <form id="logout-form" action={logout} className="hidden" />

      {coachDisplay ? (
        // Coach-side avatar chip: initials circle on the section tone +
        // display name (desktop only) + chevron, joined to the nav by a left divider.
        // Matches dash4-desktop-light.html (section 3 of the header).
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={triggerAriaLabel}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={handleTriggerKeyDown}
          className="inline-flex items-center gap-2.5 border-l border-divider-section pl-4 h-11 select-none text-text-on-section transition-opacity duration-150 hover:opacity-80 active:scale-[0.98]"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-full text-[13px] font-extrabold text-text-on-section"
            style={{
              background: "color-mix(in srgb, var(--color-accent-on-section) 25%, var(--color-section))",
            }}
          >
            {coachDisplay.initials}
          </span>
          <span className="hidden text-sm font-bold desktop:inline">{coachDisplay.label}</span>
          <span className="text-text-secondary-on-section">
            <ChevronDown open={isOpen} />
          </span>
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={handleTriggerKeyDown}
          className="inline-flex items-center gap-1.5 rounded-button whitespace-nowrap bg-card text-text-on-section font-semibold text-sm px-2.5 tablet:px-4 h-11 select-none transition-opacity duration-150 hover:opacity-80 active:scale-[0.97]"
        >
          My account
          <ChevronDown open={isOpen} />
        </button>
      )}

      {isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account menu"
          onKeyDown={handleMenuKeyDown}
          className={`absolute right-0 top-full mt-2 w-52 rounded-card bg-section text-text-on-section border border-divider-section shadow-lg z-50 overflow-hidden py-1 ${styles.dropdown}`}
        >
          {menuItems.map((item, index) => (
            <a
              key={item.href}
              href={item.href}
              role="menuitem"
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              onClick={handleItemClick}
              className={itemClass}
            >
              {item.label}
            </a>
          ))}

          <div className="my-1 border-t border-divider-section" role="separator" />

          <button
            type="submit"
            form="logout-form"
            role="menuitem"
            ref={(el) => {
              itemRefs.current[menuItems.length] = el;
            }}
            className={itemClass}
          >
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
