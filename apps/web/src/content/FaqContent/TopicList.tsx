"use client";

import { useEffect, useRef, useState } from "react";

export interface FaqTopic {
  anchor: string;
  label: string;
  questionCount: number;
}

interface TopicListProps {
  topics: readonly FaqTopic[];
}

// How long the smooth scroll to a clicked topic can take. The highlight ignores
// what passes by until then. On tall screens the last topics never reach the
// top of the page, so the click itself has to highlight them.
const JUMP_DURATION_MS = 1200;

// Sticky topic list beside the questions. Highlights the topic in view.
export default function TopicList({ topics }: TopicListProps) {
  const [activeAnchor, setActiveAnchor] = useState(topics[0]?.anchor);
  const lastClickAtRef = useRef(-Infinity);

  useEffect(() => {
    const visibleAnchors = new Set<string>();
    // Watches the band just below the header, so one topic is current at a time.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visibleAnchors.add(entry.target.id);
          else visibleAnchors.delete(entry.target.id);
        }
        const firstVisible = topics.find((topic) => visibleAnchors.has(topic.anchor));
        const isJumping = performance.now() - lastClickAtRef.current < JUMP_DURATION_MS;
        if (firstVisible && !isJumping) setActiveAnchor(firstVisible.anchor);
      },
      { rootMargin: "-100px 0px -60% 0px" },
    );
    for (const topic of topics) {
      const section = document.getElementById(topic.anchor);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [topics]);

  function handleTopicClick(anchor: string) {
    lastClickAtRef.current = performance.now();
    setActiveAnchor(anchor);
  }

  return (
    <nav
      aria-label="FAQ topics"
      className="sticky top-[calc(var(--header-height)+24px)] hidden self-start tablet:block"
    >
      <p className="mb-2 text-sm font-bold text-text-secondary">Topics</p>
      <ul>
        {topics.map((topic) => (
          <li key={topic.anchor}>
            <a
              href={`#${topic.anchor}`}
              onClick={() => handleTopicClick(topic.anchor)}
              aria-current={topic.anchor === activeAnchor ? "true" : undefined}
              className="flex min-h-11 items-center justify-between gap-2 rounded-card border border-transparent px-3.5 text-sm font-bold text-text-secondary transition-colors duration-150 hover:text-heading aria-[current=true]:border-border aria-[current=true]:bg-surface-raised aria-[current=true]:text-heading"
            >
              {topic.label}{" "}
              <span className="text-xs font-semibold text-text-secondary tabular-nums">
                {topic.questionCount}{" "}
                <span className="sr-only">
                  {topic.questionCount === 1 ? "question" : "questions"}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
