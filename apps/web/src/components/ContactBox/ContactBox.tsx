import type { ReactNode } from "react";

import BookLessonLink from "@/components/BookLessonLink";
import ContactBlock from "@/components/ContactBlock";

interface ContactBoxProps {
  heading: string;
  isAuthenticatedParent: boolean;
  // Replaces the contact chips.
  children?: ReactNode;
}

// Navy box that closes the public pages.
export default function ContactBox({
  heading,
  isAuthenticatedParent,
  children,
}: ContactBoxProps) {
  return (
    <section className="flex flex-col gap-6 rounded-media bg-section p-5 text-text-on-section [--color-focus-ring:var(--color-accent-on-section)] tablet:flex-row tablet:items-center tablet:justify-between tablet:px-10 tablet:py-9">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-text-on-section">{heading}</h2>
        {children ?? <ContactBlock prompt="Contact me." onDark />}
      </div>
      <BookLessonLink isAuthenticatedParent={isAuthenticatedParent} />
    </section>
  );
}
