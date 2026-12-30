import { useEffect, useRef, useState, type KeyboardEvent } from "react";

interface MeetRowMenuProps {
  meetName: string;
  onEdit: () => void;
  onDelete: () => void;
}

const ITEM_CLASS =
  "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-bold hover:bg-surface-soft focus-visible:bg-surface-soft";

export default function MeetRowMenu({
  meetName,
  onEdit,
  onDelete,
}: MeetRowMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>("[role=menuitem]")
      ?.focus();
    function closeOnOutsidePress(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () =>
      document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [isOpen]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      setIsOpen(false);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        "[role=menuitem]",
      ),
    ];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(current + step + items.length) % items.length]?.focus();
  }

  function choose(action: () => void): void {
    setIsOpen(false);
    triggerRef.current?.focus();
    action();
  }

  return (
    <div ref={rootRef} className="relative z-10 flex-none">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More for ${meetName}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        className="flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-surface-soft hover:text-text"
      >
        <svg
          width="16"
          height="4"
          viewBox="0 0 16 4"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="2" cy="2" r="1.75" />
          <circle cx="8" cy="2" r="1.75" />
          <circle cx="14" cy="2" r="1.75" />
        </svg>
      </button>
      {isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={meetName}
          onKeyDown={handleMenuKeyDown}
          className="absolute top-full right-0 z-20 mt-1 w-36 rounded-xl border border-border bg-surface-raised p-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onEdit)}
            className={`${ITEM_CLASS} text-text`}
          >
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onDelete)}
            className={`${ITEM_CLASS} text-danger`}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
