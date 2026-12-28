"use client";

import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CategoriesResponse,
  CoachSwimmerDetail,
  EvaluationDraft,
  GetSessionResponse,
  ScreensResponse,
  SkillForRating,
  SwimmerSkillsResponse,
} from "@swim-app/shared";
import { calculateBilateralBreathingGrade } from "@swim-app/shared";
import AddNoteForm from "@/components/AddNoteForm";
import { deleteDraft, fetchDependencyMapAction, fetchServerDraftsAction, patchSessionAction, saveDraft, submitEvaluation } from "./actions";
import type { EvaluateFieldIssue, EvaluateState, SessionDraft, SkillDraft } from "./helpers";
import {
  defaultSkillDraft,
  initialSessionDraft,
  todayLA,
  buildRatingKeys,
  buildRatingsArray,
  buildSectionGroups,
  computeSectionCounts,
  getDisambiguatedLabel,
  slugifySectionName,
  validateSubmission,
  sortIssuesForScroll,
  anchorIdForIssue,
  DOM_IDS,
} from "./helpers";
import { SCREEN_SECTIONS, SCREEN_SLUGS, type ScreenSlug } from "@swim-app/shared";

// Narrower key type. `screenSlug` comes off the server as a plain string
// but at this call site it's always one of the nine evaluate screens.
function asScreenSlug(slug: string): ScreenSlug | null {
  return (SCREEN_SLUGS as readonly string[]).includes(slug) ? (slug as ScreenSlug) : null;
}
import SessionSetup from "./SessionSetup";
import AutosaveStatus from "./AutosaveStatus";
import BreathingPatternField from "./BreathingPatternField";
import CoachingPriorityField from "./CoachingPriorityField";
import StartGroupSection from "./StartGroupSection";
import SkillGradeRow from "./SkillGradeRow";
import SideRatedRowPair from "./SideRatedRowPair";
import CalculatedSkillRow from "./CalculatedSkillRow";
import CollapsibleSection from "./CollapsibleSection";
import evaluateStyles from "./EvaluateContent.module.css";
import UndoToast from "./UndoToast";

interface EvaluateContentProps {
  swimmer: CoachSwimmerDetail;
  screens: ScreensResponse;
  prevGrades: SwimmerSkillsResponse["grades"];
  resumeDraft?: EvaluationDraft;
  // ADR 032: when present, the page runs in edit mode. The session's state
  // pre-fills the form; drafts and the server-draft banner are suppressed;
  // the submit button says "Save changes" and POSTs to PATCH.
  editSession?: GetSessionResponse;
  // Sanitized return URL used after a successful save in edit mode. The
  // route always passes one through `isSafeReturnTo`; this is optional only
  // so existing unit tests don't have to pass it. Falls back to the swimmer
  // page.
  returnTo?: string;
  // Skill catalog for the end-of-page AddNoteForm. Optional — the form
  // hides its skill select when the list is empty, which keeps existing
  // tests that don't pass categories working.
  categories?: CategoriesResponse;
  // Deep-link lesson id from ?lessonId=<uuid> (ADR 022 addendum). Carried
  // through drafts + the POST session body. Stripped silently on save
  // if the server rejects it (invalid lesson state), so a stale link
  // never blocks the coach's work. Null for ad-hoc evals.
  initialLessonId?: string | null;
}

export default function EvaluateContent({
  swimmer,
  screens,
  prevGrades,
  resumeDraft,
  editSession,
  returnTo,
  categories,
  initialLessonId,
}: EvaluateContentProps) {
  const isEditMode = editSession !== undefined;
  const effectiveReturnTo = returnTo ?? `/coach/swimmers/${swimmer.id}`;
  const metaKey = useMemo(() => `evaluate-draft-meta-${swimmer.id}`, [swimmer.id]);
  const skillsKey = useCallback((slug: string) => `evaluate-draft-skills-${swimmer.id}-${slug}`, [swimmer.id]);

  const [draft, setDraft] = useState<SessionDraft>(() => {
    // ADR 032: edit mode pre-fills from the fetched session. Key format
    // matches the create flow: `${skillId}` for non-sided, `${skillId}:left`
    // or `${skillId}:right` for sided ratings. ratingId is tracked separately
    // (see editRatingIdByKeyRef below) so the PATCH body can address each
    // rating by its id.
    if (editSession) {
      const skills: Record<string, SkillDraft> = {};
      for (const rating of editSession.ratings) {
        const key = rating.side !== null ? `${rating.skillId}:${rating.side}` : rating.skillId;
        skills[key] = {
          grade: rating.grade as 1 | 2 | 3 | 4 | 5 | null,
          notLegal: rating.notLegal,
          noConcept: rating.noConcept,
          capacityValue: rating.capacityValue ?? "",
          capacityUnit: rating.capacityUnit,
          measurementValue: rating.measurementValue ?? "",
          measurementUnit: rating.measurementUnit,
          note: rating.note ?? "",
          faultTags: rating.faultTags,
          detailsOpen: false,
          golfScoreCategory: rating.golfScoreCategory,
          // Pass 2c: pre-fill golf-score inputs from the stored pair so
          // edit mode shows the coach exactly what was saved.
          timeSeconds: rating.timeSeconds === null ? "" : String(rating.timeSeconds),
          strokeCountValue: rating.strokeCountValue === null ? "" : String(rating.strokeCountValue),
        };
      }
      return {
        screenSlug: editSession.screenSlug,
        sessionDate: editSession.sessionDate,
        context: editSession.context,
        coachingPriority: editSession.coachingPriority ?? "",
        breathingPattern: editSession.breathingPattern,
        skills,
        // Edit mode never re-binds the lesson link (identity-level,
        // ADR 022). Keep it null — PATCH flow doesn't send lessonId.
        lessonId: null,
      };
    }
    if (resumeDraft) {
      const skills: Record<string, SkillDraft> = {};
      for (const [key, entry] of Object.entries(resumeDraft.payload)) {
        skills[key] = {
          grade: entry.grade,
          notLegal: entry.notLegal,
          noConcept: entry.noConcept,
          capacityValue: entry.capacityValue,
          capacityUnit: entry.capacityUnit,
          measurementValue: entry.measurementValue,
          measurementUnit: entry.measurementUnit,
          note: entry.note,
          faultTags: entry.faultTags,
          detailsOpen: false,
          golfScoreCategory: entry.golfScoreCategory,
          timeSeconds: entry.timeSeconds ?? "",
          strokeCountValue: entry.strokeCountValue ?? "",
        };
      }
      return {
        screenSlug: resumeDraft.screenSlug,
        sessionDate: resumeDraft.sessionDate ?? todayLA(),
        context: resumeDraft.context,
        coachingPriority: resumeDraft.coachingPriority ?? "",
        breathingPattern: resumeDraft.breathingPattern,
        skills,
        lessonId: resumeDraft.lessonId ?? null,
      };
    }
    const fresh = initialSessionDraft();
    // Fresh draft: carry the deep-link lesson id in from ?lessonId.
    // Edit + resume-draft branches already handle their own cases.
    return { ...fresh, lessonId: initialLessonId ?? null };
  });

  // In edit mode, map draft keys back to the live ratingIds for the PATCH
  // body. Refreshed when the 409 banner triggers a re-fetch.
  const editRatingIdByKeyRef = useRef<Map<string, string>>(
    new Map(
      editSession?.ratings.map((rating) => [
        rating.side !== null ? `${rating.skillId}:${rating.side}` : rating.skillId,
        rating.ratingId,
      ]) ?? [],
    ),
  );
  // "This evaluation was edited elsewhere" banner on 409.
  const [staleBanner, setStaleBanner] = useState(false);
  const [skillSearch, setSkillSearch] = useState("");
  // Open/closed state per section, keyed by section NAME (unique per screen).
  // A section is "open" when its entry is `true`. Default initialized in an
  // effect once we know the screen's section groups — see openSections effect.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  // ADR 036 Phase 8 Part B Stop 3 piece 12 (animation audit #2):
  // mastered-moment state. `recentMasteryKey` is the draftKey that
  // just crossed into grade 5 — rendered as an inline chip next to
  // the row's label, cleared after ~2 seconds. A Set in a ref tracks
  // which keys have already fired in this session so re-selecting 5
  // after bouncing to another grade doesn't retrigger the badge.
  const firedMasteryRef = useRef<Set<string>>(new Set());
  const [recentMasteryKey, setRecentMasteryKey] = useState<string | null>(null);
  const [depSuggestion, setDepSuggestion] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "loaded"; chain: Array<{ slug: string; grade: unknown; sortOrder: number }> | null }
    | { status: "error" }
  >({ status: "idle" });
  const mountedRef = useRef(false);
  const savedAtRef = useRef<number>(0);
  const savedScreenSlugRef = useRef<string>("");
  const [serverDraftId, setServerDraftId] = useState<string | null>(resumeDraft?.id ?? null);
  const [draftSaveState, setDraftSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Pass 2b: timestamp of the last successful draft save, surfaced via
  // AutosaveStatus. Null until the first save lands.
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<number | null>(null);

  // Server draft detection
  const [serverDraftsBySlug, setServerDraftsBySlug] = useState<Map<string, import("@swim-app/shared").EvaluationDraft>>(new Map());
  const [bannerDraft, setBannerDraft] = useState<import("@swim-app/shared").EvaluationDraft | null>(null);
  const [showBannerConfirm, setShowBannerConfirm] = useState(false);
  // Surfaces a deleteDraft() failure to the coach. Without this, a failed
  // delete leaves the draft in the list on next reload — the coach starts a
  // second evaluation on the same swimmer thinking the first was discarded.
  const [draftDeleteError, setDraftDeleteError] = useState<string | null>(null);
  const serverDraftsFetchedRef = useRef(false);
  // Debounced server save
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftChangedRef = useRef(false);
  const isFirstDraftRenderRef = useRef(true);
  // Always-current draft ref for save-on-hide
  const pendingDraftRef = useRef(draft);

  // Restore draft from localStorage on mount (skip when a resumeDraft was
  // provided, and skip entirely in edit mode — ADR 032 says edit mode is a
  // one-shot form that doesn't touch the draft).
  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    if (resumeDraft) return;
    if (isEditMode) return;
    try {
      const meta = JSON.parse(localStorage.getItem(metaKey) ?? "null");
      if (meta && typeof meta === "object") {
        const { screenSlug, sessionDate, context, coachingPriority, breathingPattern } = meta as Partial<SessionDraft>;
        const storedScreenSlug = typeof screenSlug === "string" ? screenSlug : "";
        let skills: Record<string, SkillDraft> = {};
        if (storedScreenSlug) {
          const skillsStored = JSON.parse(localStorage.getItem(skillsKey(storedScreenSlug)) ?? "null");
          if (skillsStored && typeof skillsStored === "object" && "skills" in skillsStored) {
            skills = skillsStored.skills as Record<string, SkillDraft>;
          }
        }
        const metaLessonId = (meta as { lessonId?: unknown }).lessonId;
        setDraft({
          screenSlug: storedScreenSlug,
          sessionDate: typeof sessionDate === "string" ? sessionDate : todayLA(),
          context: context === "drill" || context === "practice" || context === "race" ? context : null,
          coachingPriority: typeof coachingPriority === "string" ? coachingPriority : "",
          breathingPattern:
            breathingPattern === "every_1" || breathingPattern === "every_2" ||
            breathingPattern === "every_3" || breathingPattern === "every_4" ||
            breathingPattern === "every_5" || breathingPattern === "other"
              ? breathingPattern
              : null,
          skills,
          lessonId: typeof metaLessonId === "string" ? metaLessonId : null,
        });
      }
    } catch {
      // ignore
    }
  }, [swimmer.id, metaKey, skillsKey, resumeDraft, isEditMode]);

  // Deep link: ?skill=<slug> on arrival from the progress page's "What to work
  // on next" list. Scrolls to the target skill, opens its section tab, and
  // flashes a visible ring (+ keyboard focus) so the coach can spot the row
  // after the smooth scroll settles.
  //
  // When the restored draft is on a different screen than the target skill,
  // the earlier silent-fallback path would honor the draft and drop the deep
  // link on the floor. Now that case surfaces a choice modal so the coach can
  // pick: continue the in-progress evaluation, or discard it and jump to the
  // target screen.
  //
  // Declared BEFORE the save-to-localStorage effect so it reads the pristine
  // stored value before `save` overwrites it with the initial empty draft on
  // the first commit.
  const deepLinkConsumedRef = useRef(false);
  const deepLinkSlugRef = useRef<string | null>(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("skill")
      : null,
  );
  const pendingHighlightSlugRef = useRef<string | null>(null);
  const [deepLinkConflict, setDeepLinkConflict] = useState<{
    slug: string;
    targetScreenSlug: string;
    targetScreenName: string;
    targetSkillName: string;
    storedScreenName: string;
  } | null>(null);

  function highlightSkill(skillId: string): void {
    requestAnimationFrame(() => {
      const element = document.getElementById(`skill-${skillId}`);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add(evaluateStyles.deepLinkHighlight!);
      if (!element.hasAttribute("tabindex")) {
        element.setAttribute("tabindex", "-1");
      }
      try {
        (element as HTMLElement).focus({ preventScroll: true });
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        element.classList.remove(evaluateStyles.deepLinkHighlight!);
      }, 2000);
    });
  }

  function focusDeepLinkOnCurrentScreen(slug: string, screen: ScreensResponse[number]): void {
    const screenSlug = asScreenSlug(screen.screenSlug);
    const sections = screenSlug !== null ? SCREEN_SECTIONS[screenSlug] : [];
    const sectionMatch = sections.find((section) => section.slugs.includes(slug));
    if (sectionMatch) {
      setOpenSections((prev) => ({ ...prev, [sectionMatch.name]: true }));
    }
    const match = screen.skills.find((skill) => skill.slug === slug);
    if (match) highlightSkill(match.id);
  }

  useEffect(() => {
    if (deepLinkConsumedRef.current) return;
    if (deepLinkConflict !== null) return;
    const slug = deepLinkSlugRef.current;
    if (slug === null) {
      deepLinkConsumedRef.current = true;
      return;
    }
    const currentScreen = screens.find((screen) => screen.screenSlug === draft.screenSlug);
    const currentSkill = currentScreen?.skills.find((skill) => skill.slug === slug) ?? null;
    if (currentSkill !== null && currentScreen !== undefined) {
      focusDeepLinkOnCurrentScreen(slug, currentScreen);
      deepLinkConsumedRef.current = true;
      deepLinkSlugRef.current = null;
      return;
    }

    const targetScreen = screens.find((screen) =>
      screen.skills.some((skill) => skill.slug === slug),
    );
    if (targetScreen === undefined) {
      // Slug isn't in the catalog — nothing to jump to.
      deepLinkConsumedRef.current = true;
      deepLinkSlugRef.current = null;
      return;
    }
    const targetSkill = targetScreen.skills.find((skill) => skill.slug === slug)!;

    // Current draft is on another screen — surface the choice modal rather
    // than silently honoring the in-progress draft.
    if (currentScreen !== undefined && draft.screenSlug !== "") {
      setDeepLinkConflict({
        slug,
        targetScreenSlug: targetScreen.screenSlug,
        targetScreenName: targetScreen.name,
        targetSkillName: targetSkill.name,
        storedScreenName: currentScreen.name,
      });
      return;
    }

    // Draft.screenSlug is "" at this point. Peek at localStorage directly
    // — the restore effect fires on the same commit and may not have
    // updated draft yet.
    let storedScreenSlug: string | null = null;
    try {
      const metaRaw = localStorage.getItem(metaKey);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw) as { screenSlug?: string };
        storedScreenSlug = typeof meta.screenSlug === "string" ? meta.screenSlug : null;
      }
    } catch {
      // ignore
    }
    if (storedScreenSlug && storedScreenSlug !== "") {
      const storedScreen = screens.find((screen) => screen.screenSlug === storedScreenSlug);
      const storedHasSlug = storedScreen?.skills.some((skill) => skill.slug === slug) ?? false;
      if (storedHasSlug) {
        // Wait for restore to flush; the effect re-runs with the new
        // draft.screenSlug and the top branch takes over.
        return;
      }
      if (storedScreen !== undefined) {
        setDeepLinkConflict({
          slug,
          targetScreenSlug: targetScreen.screenSlug,
          targetScreenName: targetScreen.name,
          targetSkillName: targetSkill.name,
          storedScreenName: storedScreen.name,
        });
        return;
      }
    }

    // No stored draft to conflict with — switch to the target screen and
    // let the next effect pass handle the scroll + highlight.
    pendingHighlightSlugRef.current = slug;
    handleScreenChange(targetScreen.screenSlug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screens, draft.screenSlug, deepLinkConflict]);

  // After a handleScreenChange triggered by the deep link, the target
  // screen's skill list is available on the next render. Pick up the
  // pending slug and run the scroll + highlight.
  useEffect(() => {
    const pendingSlug = pendingHighlightSlugRef.current;
    if (pendingSlug === null) return;
    const currentScreen = screens.find((screen) => screen.screenSlug === draft.screenSlug);
    const match = currentScreen?.skills.find((skill) => skill.slug === pendingSlug);
    if (match && currentScreen !== undefined) {
      focusDeepLinkOnCurrentScreen(pendingSlug, currentScreen);
      pendingHighlightSlugRef.current = null;
      deepLinkConsumedRef.current = true;
      deepLinkSlugRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.screenSlug, screens]);

  function handleDeepLinkContinue(): void {
    deepLinkConsumedRef.current = true;
    deepLinkSlugRef.current = null;
    setDeepLinkConflict(null);
  }

  async function handleDeepLinkSwitch(): Promise<void> {
    if (!deepLinkConflict) return;
    const { slug, targetScreenSlug } = deepLinkConflict;
    const draftIdToDelete = serverDraftId;
    // Close the modal and complete the local switch BEFORE the server
    // round-trip so a rejected or failed delete can't strand the UI
    // with the modal open and the local draft already gone.
    try {
      const metaRaw = localStorage.getItem(metaKey);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw) as { screenSlug?: string };
        const storedSlug = typeof meta.screenSlug === "string" ? meta.screenSlug : null;
        if (storedSlug) localStorage.removeItem(skillsKey(storedSlug));
      }
      localStorage.removeItem(metaKey);
    } catch {
      // ignore
    }
    pendingHighlightSlugRef.current = slug;
    setDeepLinkConflict(null);
    setServerDraftId(null);
    // Reset the whole draft to its initial shape before switching so
    // coaching priority / breathing pattern from the abandoned screen
    // don't bleed into the new one.
    setDraft({ ...initialSessionDraft(), screenSlug: targetScreenSlug });
    setOpenSections({});
    if (draftIdToDelete !== null) {
      try {
        const result = await deleteDraft(draftIdToDelete);
        if (!result.ok) {
          setDraftDeleteError(
            "Couldn't remove the old draft from the server. It may reappear later.",
          );
        }
      } catch {
        setDraftDeleteError(
          "Couldn't remove the old draft from the server. It may reappear later.",
        );
      }
    }
  }

  // Persist draft to localStorage on every change. Suppressed in edit mode
  // — ADR 032 says edit mode never writes draft state locally.
  useEffect(() => {
    if (isEditMode) return;
    try {
      localStorage.setItem(metaKey, JSON.stringify({
        screenSlug: draft.screenSlug,
        sessionDate: draft.sessionDate,
        context: draft.context,
        coachingPriority: draft.coachingPriority,
        breathingPattern: draft.breathingPattern,
        lessonId: draft.lessonId,
      }));
      if (draft.screenSlug) {
        localStorage.setItem(skillsKey(draft.screenSlug), JSON.stringify({ skills: draft.skills }));
      }
    } catch {
      // ignore
    }
  }, [draft, swimmer.id, metaKey, skillsKey, isEditMode]);

  // Fetch dep suggestion when screenSlug changes
  useEffect(() => {
    if (!draft.screenSlug) {
      setDepSuggestion({ status: "idle" });
      return;
    }
    setDepSuggestion({ status: "loading" });
    fetchDependencyMapAction(swimmer.id, draft.screenSlug)
      .then((result) => {
        if (!result.ok) {
          setDepSuggestion({ status: "error" });
        } else {
          setDepSuggestion({ status: "loaded", chain: result.chain });
        }
      })
      .catch(() => {
        setDepSuggestion({ status: "error" });
      });
  }, [draft.screenSlug, swimmer.id]);

  // ADR 032: in edit mode the form action is the PATCH wrapper, bound to
  // the target session id and the sanitized returnTo. In create mode it's
  // the existing submitEvaluation action.
  const boundAction = useMemo(
    () =>
      isEditMode
        ? patchSessionAction.bind(null, editSession!.sessionId, effectiveReturnTo)
        : submitEvaluation.bind(null, swimmer.id),
    [isEditMode, editSession, effectiveReturnTo, swimmer.id],
  );
  const [state, formAction, isPending] = useActionState<EvaluateState, FormData>(
    boundAction,
    { status: "idle" },
  );

  // Capture savedAt, clear localStorage, and clean up server draft on success.
  useEffect(() => {
    if (state.status === "saved") {
      savedAtRef.current = Date.now();
      try {
        localStorage.removeItem(metaKey);
        const slug = savedScreenSlugRef.current;
        if (slug) {
          localStorage.removeItem(skillsKey(slug));
        }
      } catch {
        // ignore
      }
      if (serverDraftId) {
        // Post-save cleanup. If the delete fails the submitted session is
        // still in the API; the lingering draft would reappear next visit
        // and look like unsaved work. Surface the failure so Jason can act.
        void (async () => {
          const result = await deleteDraft(serverDraftId);
          if (!result.ok) {
            setDraftDeleteError(
              "The session saved, but the draft couldn't be removed. Discard it manually.",
            );
          }
        })();
      }
    }
  // serverDraftId intentionally excluded — we only want to delete once on the saved event
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, metaKey, skillsKey]);

  // ADR 032: on a 409 from PATCH, show the banner and let the coach decide
  // whether to review and resubmit. The server already refuses the save, so
  // nothing of theirs is lost; keeping local edits around means they can
  // adjust and retry without re-entering everything. If they want a fresh
  // read of the server state, they can navigate away and back.
  useEffect(() => {
    if (state.status === "stale") setStaleBanner(true);
  }, [state.status]);

  // Keep pendingDraftRef in sync with latest draft
  useEffect(() => {
    pendingDraftRef.current = draft;
  }, [draft]);

  // Fetch server drafts once on mount. Skipped in edit mode (no draft list
  // to merge with).
  useEffect(() => {
    if (serverDraftsFetchedRef.current) return;
    serverDraftsFetchedRef.current = true;
    if (isEditMode) return;
    fetchServerDraftsAction(swimmer.id)
      .then((drafts) => {
        const map = new Map<string, import("@swim-app/shared").EvaluationDraft>();
        for (const serverDraft of drafts) {
          map.set(serverDraft.screenSlug, serverDraft);
        }
        setServerDraftsBySlug(map);
      })
      .catch(() => null);
  }, [swimmer.id, isEditMode]);

  // Show banner when current screen has a server draft (not already loaded).
  // Suppressed in edit mode.
  useEffect(() => {
    if (isEditMode) return;
    if (!draft.screenSlug || serverDraftsBySlug.size === 0) return;
    const found = serverDraftsBySlug.get(draft.screenSlug);
    if (found && found.id !== serverDraftId) {
      setBannerDraft(found);
    } else {
      setBannerDraft(null);
      setShowBannerConfirm(false);
    }
    // serverDraftId intentionally omitted — only re-evaluate when slug or server list changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.screenSlug, serverDraftsBySlug, isEditMode]);

  // Debounced server autosave — fires ~20s after last draft change. Skipped
  // in edit mode (no server draft row to update).
  useEffect(() => {
    if (isFirstDraftRenderRef.current) {
      isFirstDraftRenderRef.current = false;
      return;
    }
    if (isEditMode) return;
    if (!draft.screenSlug) return;
    draftChangedRef.current = true;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      void saveDraftNow(pendingDraftRef.current);
    }, 20_000);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save on page hide (tab close, navigate away) — clears debounce timer.
  // Suppressed in edit mode.
  useEffect(() => {
    if (isEditMode) return;
    function onHide() {
      if (!pendingDraftRef.current.screenSlug || !draftChangedRef.current) return;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      void saveDraftNow(pendingDraftRef.current);
    }
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [isEditMode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveDraftNow(draftToSave: SessionDraft): Promise<void> {
    if (!draftToSave.screenSlug) return;
    setDraftSaveState("saving");
    const payload: Record<string, import("@swim-app/shared").DraftSkillPayload> = {};
    for (const [key, skillDraft] of Object.entries(draftToSave.skills)) {
      payload[key] = {
        grade: skillDraft.grade,
        notLegal: skillDraft.notLegal,
        noConcept: skillDraft.noConcept,
        faultTags: skillDraft.faultTags,
        capacityValue: skillDraft.capacityValue,
        capacityUnit: skillDraft.capacityUnit,
        measurementValue: skillDraft.measurementValue,
        measurementUnit: skillDraft.measurementUnit,
        golfScoreCategory: skillDraft.golfScoreCategory,
        timeSeconds: skillDraft.timeSeconds,
        strokeCountValue: skillDraft.strokeCountValue,
        note: skillDraft.note,
      };
    }
    const result = await saveDraft(swimmer.id, draftToSave.screenSlug, {
      sessionDate: draftToSave.sessionDate || null,
      context: draftToSave.context,
      coachingPriority: draftToSave.coachingPriority || null,
      breathingPattern: draftToSave.breathingPattern,
      payload,
      // Carry the deep-link lesson id through drafts so save-and-resume
      // doesn't lose it (ADR 022 addendum). Null means "no link" — the
      // server will set the column to null.
      lessonId: draftToSave.lessonId,
    });
    if (result.status === "saved") {
      setServerDraftId(result.id);
      setDraftSaveState("saved");
      setLastDraftSavedAt(Date.now());
      draftChangedRef.current = false;
    } else {
      setDraftSaveState("error");
    }
  }

  function handleSaveDraft(): void {
    void saveDraftNow(pendingDraftRef.current);
  }

  function handleScreenChange(newScreenSlug: string) {
    let skills: Record<string, SkillDraft> = {};
    try {
      const stored = JSON.parse(localStorage.getItem(skillsKey(newScreenSlug)) ?? "null");
      if (stored && typeof stored === "object" && "skills" in stored) {
        skills = stored.skills as Record<string, SkillDraft>;
      }
    } catch { /* ignore */ }
    const needsBreathing = newScreenSlug === "freestyle" || newScreenSlug === "butterfly";
    setDraft((prev) => ({
      ...prev,
      screenSlug: newScreenSlug,
      breathingPattern: needsBreathing ? prev.breathingPattern : null,
      skills,
    }));
    // Reset open-section state whenever the screen changes. The effect that
    // seeds defaults for the new screen will populate it on the next render.
    setOpenSections({});
  }

  function handleResumeBannerDraft() {
    if (!bannerDraft) return;
    const skills: Record<string, SkillDraft> = {};
    for (const [key, entry] of Object.entries(bannerDraft.payload)) {
      skills[key] = {
        grade: entry.grade,
        notLegal: entry.notLegal,
        noConcept: entry.noConcept,
        capacityValue: entry.capacityValue,
        capacityUnit: entry.capacityUnit,
        measurementValue: entry.measurementValue,
        measurementUnit: entry.measurementUnit,
        note: entry.note,
        faultTags: entry.faultTags,
        detailsOpen: false,
        golfScoreCategory: entry.golfScoreCategory,
        timeSeconds: entry.timeSeconds ?? "",
        strokeCountValue: entry.strokeCountValue ?? "",
      };
    }
    setDraft({
      screenSlug: bannerDraft.screenSlug,
      sessionDate: bannerDraft.sessionDate ?? todayLA(),
      context: bannerDraft.context,
      coachingPriority: bannerDraft.coachingPriority ?? "",
      breathingPattern: bannerDraft.breathingPattern,
      skills,
      lessonId: bannerDraft.lessonId ?? null,
    });
    setServerDraftId(bannerDraft.id);
    setBannerDraft(null);
    setShowBannerConfirm(false);
    setOpenSections({});
  }

  async function handleStartFreshConfirmed() {
    if (!bannerDraft) return;
    const draftId = bannerDraft.id;
    setBannerDraft(null);
    setShowBannerConfirm(false);
    const result = await deleteDraft(draftId);
    if (!result.ok) {
      setDraftDeleteError(
        "Couldn't discard that draft. Try again from the swimmer page.",
      );
    }
  }

  function patchSkill(key: string, patch: Partial<SkillDraft>) {
    setDraft((prev) => ({
      ...prev,
      skills: {
        ...prev.skills,
        [key]: { ...(prev.skills[key] ?? defaultSkillDraft()), ...patch },
      },
    }));
  }

  // Fire the mastery badge for one draft key at a time. Deduped per
  // session so a single skill can only show the badge once — the
  // row component already checked prevGrade + draft before calling
  // this, so by the time we get here we know the crossing is real.
  function handleMastery(key: string) {
    if (firedMasteryRef.current.has(key)) return;
    firedMasteryRef.current.add(key);
    setRecentMasteryKey(key);
    const timeout = window.setTimeout(() => {
      setRecentMasteryKey((current) => (current === key ? null : current));
    }, 2200);
    // No cleanup — the timeout is short and the component outlives it.
    void timeout;
  }

  const selectedScreen = screens.find((screen) => screen.screenSlug === draft.screenSlug) ?? null;

  const slugToName = Object.fromEntries(
    screens.flatMap((screen) => screen.skills.map((skill) => [skill.slug, skill.name])),
  );

  const ratingsArray = useMemo(
    () => (selectedScreen ? buildRatingsArray(selectedScreen.skills, draft.skills) : []),
    [selectedScreen, draft.skills],
  );
  const ratingKeys = useMemo(
    () => (selectedScreen ? buildRatingKeys(selectedScreen.skills, draft.skills) : []),
    [selectedScreen, draft.skills],
  );
  const submitEnabled = !isPending;

  const [clientIssues, setClientIssues] = useState<EvaluateFieldIssue[]>([]);
  const [tapNonce, setTapNonce] = useState(0);
  const [serverIssueNonce, setServerIssueNonce] = useState(0);

  const serverIssues: EvaluateFieldIssue[] = useMemo(
    () => (state.status === "error" && state.issues ? state.issues : []),
    [state],
  );

  useEffect(() => {
    if (state.status === "error" && serverIssues.length > 0) {
      setServerIssueNonce((prev) => prev + 1);
    }
  }, [state, serverIssues.length]);

  const activeIssues = clientIssues.length > 0 ? clientIssues : serverIssues;

  const issuesByDraftKey = useMemo(() => {
    const map = new Map<string, EvaluateFieldIssue[]>();
    for (const issue of activeIssues) {
      if (issue.ratingIndex === undefined) continue;
      const key = ratingKeys[issue.ratingIndex];
      if (key === undefined) continue;
      const list = map.get(key) ?? [];
      list.push(issue);
      map.set(key, list);
    }
    return map;
  }, [activeIssues, ratingKeys]);
  const sessionLevelIssues = useMemo(
    () => activeIssues.filter((issue) => issue.ratingIndex === undefined),
    [activeIssues],
  );
  const coachingPriorityIssue = sessionLevelIssues.find((issue) => issue.field === "coachingPriority");
  const sessionSetupIssues = useMemo(
    () => sessionLevelIssues.filter((issue) => issue.field !== "coachingPriority" && issue.field !== "ratings"),
    [sessionLevelIssues],
  );
  const ratingsIssue = sessionLevelIssues.find((issue) => issue.field === "ratings");

  const screenSections = (() => {
    if (selectedScreen === null) return null;
    const slug = asScreenSlug(selectedScreen.screenSlug);
    return slug !== null ? SCREEN_SECTIONS[slug] : null;
  })();

  const sectionGroups = selectedScreen !== null && screenSections !== null
    ? buildSectionGroups(selectedScreen, screenSections)
    : null;

  // Seed the open-sections map when the screen first renders (or changes).
  // Default: single-section screens auto-open; multi-section screens open
  // "The swim" if it exists, otherwise the first section. Keyed by section
  // name, which is unique per screen. Only seeds when the map is empty for
  // the current screen so toggling by the coach isn't clobbered.
  useEffect(() => {
    if (sectionGroups === null) return;
    const anyOpen = sectionGroups.some((section) => openSections[section.name]);
    if (anyOpen) return;
    const defaults: Record<string, boolean> = {};
    if (sectionGroups.length === 1 && sectionGroups[0]) {
      defaults[sectionGroups[0].name] = true;
    } else {
      const theSwim = sectionGroups.find((section) => section.name === "The swim");
      const target = theSwim ?? sectionGroups[0];
      if (target) defaults[target.name] = true;
    }
    setOpenSections(defaults);
    // Intentionally keyed to the screen slug — we only want to re-seed when
    // the screen itself changes, not on every section-group recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.screenSlug]);

  // Which section does a given rating-key (`${skillId}` or `${skillId}:side`)
  // belong to? Used to open the right collapsible before scrolling to the
  // issue. A skill may appear in more than one section on the same screen
  // (push-off, streamline-in-motion) — we return the first match so the
  // scroll anchor and the opened section stay in sync.
  const sectionNameForSkillId = useMemo(() => {
    if (sectionGroups === null) return (): string | null => null;
    const map = new Map<string, string>();
    for (const section of sectionGroups) {
      for (const skill of section.skills) {
        if (!map.has(skill.id)) {
          map.set(skill.id, section.name);
        }
      }
    }
    return (skillId: string): string | null => map.get(skillId) ?? null;
  }, [sectionGroups]);

  // Per-section rated / total counts for the tab chips. Logic lives in
  // helpers.ts as `computeSectionCounts` so the composite-start branch
  // (track-start / relay-start / back-start) is unit-testable in
  // evaluateHelpers.test.ts.
  const sectionCounts = useMemo(
    () => computeSectionCounts(sectionGroups, selectedScreen?.skills ?? [], draft.skills),
    [sectionGroups, draft.skills, selectedScreen],
  );

  // Scroll to and focus the first invalid field whenever the coach taps Save
  // with issues, OR whenever a new server 422 arrives. If the issue lives in
  // a non-active section, switch the tab first (via rAF) so the DOM anchor
  // exists on the second frame. Session-level issues scroll synchronously —
  // their anchors are always mounted.
  useEffect(() => {
    if (activeIssues.length === 0) return;
    if (tapNonce === 0 && serverIssueNonce === 0) return;
    const sorted = sortIssuesForScroll(activeIssues);
    const first = sorted[0];
    if (!first) return;
    const anchor = anchorIdForIssue(first, ratingKeys);
    if (!anchor) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function doScroll() {
      const el = document.getElementById(anchor!);
      if (!el) return;
      el.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "center",
      });
      const focusTarget = el.querySelector<HTMLElement>(
        "input:not([type='hidden']), select, textarea, [role='group'] button, button[type='button']",
      );
      focusTarget?.focus({ preventScroll: true });
    }

    // Per-skill issue: open the section that owns the skill (if it's
    // currently collapsed) and wait a frame so the anchor is mounted before
    // scrolling. Otherwise, scroll synchronously.
    let needsSectionOpen = false;
    if (first.ratingIndex !== undefined) {
      const key = ratingKeys[first.ratingIndex];
      if (key !== undefined) {
        const skillId = key.split(":")[0] ?? key;
        const sectionName = sectionNameForSkillId(skillId);
        if (sectionName !== null && !openSections[sectionName]) {
          setOpenSections((prev) => ({ ...prev, [sectionName]: true }));
          needsSectionOpen = true;
        }
      }
    }

    if (needsSectionOpen) {
      requestAnimationFrame(doScroll);
    } else {
      doScroll();
    }
    // Intentional: nonces drive this effect; activeIssues identity isn't a
    // dependency so re-renders without a new tap don't re-scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tapNonce, serverIssueNonce]);

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    savedScreenSlugRef.current = draft.screenSlug;
    setTapNonce((prev) => prev + 1);
    const issues = validateSubmission(draft, ratingsArray, selectedScreen?.skills);
    if (issues.length > 0) {
      event.preventDefault();
      setClientIssues(issues);
      return;
    }
    setClientIssues([]);
  }

  // Empty / whitespace-only priority goes over the wire as null so the API
  // writes NULL to the DB rather than hitting the `<> ''` check constraint.
  const trimmedPriority = draft.coachingPriority.trim();
  const bodyJson = isEditMode
    ? JSON.stringify({
        sessionDate: draft.sessionDate,
        context: draft.context,
        coachingPriority: trimmedPriority.length > 0 ? trimmedPriority : null,
        breathingPattern: draft.breathingPattern,
        // PATCH body expects per-rating objects keyed by ratingId. Every
        // draft row that maps to a live ratingId is forwarded. Rows the
        // coach has not touched produce no-op diffs on the server.
        ratings: ratingsArray.flatMap((rating) => {
          const key =
            rating.side !== null ? `${rating.skillId}:${rating.side}` : rating.skillId;
          const ratingId = editRatingIdByKeyRef.current.get(key);
          if (!ratingId) return [];
          return [
            {
              ratingId,
              grade: rating.grade,
              notLegal: rating.notLegal,
              noConcept: rating.noConcept,
              side: rating.side,
              capacityValue: rating.capacityValue,
              capacityUnit: rating.capacityUnit,
              measurementValue: rating.measurementValue,
              measurementUnit: rating.measurementUnit,
              golfScoreCategory: rating.golfScoreCategory,
              timeSeconds: rating.timeSeconds,
              strokeCountValue: rating.strokeCountValue,
              note: rating.note,
              faultTags: rating.faultTags,
            },
          ];
        }),
      })
    : JSON.stringify({
        screenSlug: draft.screenSlug,
        sessionDate: draft.sessionDate,
        context: draft.context,
        coachingPriority: trimmedPriority.length > 0 ? trimmedPriority : null,
        breathingPattern: draft.breathingPattern,
        ratings: ratingsArray,
        // ADR 022 addendum: optional link back to the lesson this
        // evaluation was captured during. Only send when we have one
        // — omitting the key is equivalent to null on the server and
        // keeps the payload clean in the ad-hoc case.
        ...(draft.lessonId !== null && { lessonId: draft.lessonId }),
      });

  const searchResults = useMemo(() => {
    if (!skillSearch.trim() || !sectionGroups) return [];
    const query = skillSearch.toLowerCase();
    const seen = new Set<string>();
    const results: Array<{ skill: SkillForRating; sectionName: string }> = [];
    for (const section of sectionGroups) {
      for (const skill of section.skills) {
        if (skill.type === "rollup") continue;
        // De-dup by skill id so a shared skill (push-off, streamline-in-motion)
        // appears once in search even when it renders in two sections. The
        // section we keep is the first one it appeared in, which jumpToSkill
        // will open.
        if (skill.name.toLowerCase().includes(query) && !seen.has(skill.id)) {
          results.push({ skill, sectionName: section.name });
          seen.add(skill.id);
        }
      }
    }
    return results.slice(0, 8);
  }, [skillSearch, sectionGroups]);

  function jumpToSkill(skill: SkillForRating, sectionName: string) {
    setOpenSections((prev) => ({ ...prev, [sectionName]: true }));
    setSkillSearch("");
    requestAnimationFrame(() => {
      document.getElementById(`skill-${skill.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  function renderSkill(
    skill: SkillForRating,
    screen: typeof screens[number],
    options?: {
      reactKey?: string;
      anchorId?: string;
      scope?: ReadonlyArray<SkillForRating>;
    },
  ) {
    const reactKey = options?.reactKey ?? skill.id;
    const anchorId = options?.anchorId;
    const label = options?.scope ? getDisambiguatedLabel(skill, options.scope) : skill.name;
    if (skill.type === "rollup") {
      let calculatedGrade: 1 | 2 | 3 | 4 | 5 | null = null;
      if (skill.slug === "free-bilateral-breathing") {
        const breathingSkill = screen.skills.find((s) => s.slug === "breathing-timing-free");
        if (breathingSkill) {
          const leftGrade = draft.skills[`${breathingSkill.id}:left`]?.grade ?? null;
          const rightGrade = draft.skills[`${breathingSkill.id}:right`]?.grade ?? null;
          calculatedGrade = calculateBilateralBreathingGrade(leftGrade, rightGrade);
        }
      }
      const prev = prevGrades[skill.slug];
      return (
        <CalculatedSkillRow
          key={reactKey}
          skill={skill}
          label={label}
          calculatedGrade={calculatedGrade}
          {...(prev !== undefined && { prevGrade: prev })}
        />
      );
    }
    if (skill.ratedPerSide) {
      const leftIssues = issuesByDraftKey.get(`${skill.id}:left`);
      const rightIssues = issuesByDraftKey.get(`${skill.id}:right`);
      const prevLeft = prevGrades[`${skill.slug}:left`];
      const prevRight = prevGrades[`${skill.slug}:right`];
      return (
        <SideRatedRowPair
          key={reactKey}
          skill={skill}
          label={label}
          leftDraft={draft.skills[`${skill.id}:left`] ?? defaultSkillDraft()}
          rightDraft={draft.skills[`${skill.id}:right`] ?? defaultSkillDraft()}
          onChange={patchSkill}
          onMastery={handleMastery}
          masteredKey={recentMasteryKey}
          {...(anchorId !== undefined && { anchorId })}
          {...(leftIssues !== undefined && { leftIssues })}
          {...(rightIssues !== undefined && { rightIssues })}
          {...(prevLeft !== undefined && { prevGradeLeft: prevLeft })}
          {...(prevRight !== undefined && { prevGradeRight: prevRight })}
        />
      );
    }
    const rowIssues = issuesByDraftKey.get(skill.id);
    const prev = prevGrades[skill.slug];
    return (
      <SkillGradeRow
        key={reactKey}
        skill={skill}
        draftKey={skill.id}
        label={label}
        draft={draft.skills[skill.id] ?? defaultSkillDraft()}
        onChange={patchSkill}
        onMastery={handleMastery}
        masteredKey={recentMasteryKey}
        {...(anchorId !== undefined && { anchorId })}
        {...(rowIssues !== undefined && { issues: rowIssues })}
        {...(prev !== undefined && { prevGrade: prev })}
      />
    );
  }

  // ── Success screen ────────────────────────────────────────────────────────────

  if (state.status === "saved") {
    return (
      <div className="flex flex-col flex-1">
        <main className="flex-1 px-page py-8">
          <div className="mx-auto max-w-content flex flex-col gap-6">
            <h1 className="text-heading" style={{ color: "var(--color-text)" }}>
              Evaluation saved for {swimmer.firstName}
            </h1>

            {/* UndoToast only applies to brand-new evaluations. ADR 032 edit
                mode preserves the pre-correction row via the supersede chain,
                so an undo-via-delete would never be the right action here. */}
            {!isEditMode && (
              <UndoToast
                swimmer={swimmer}
                sessionId={state.sessionId}
                savedAt={savedAtRef.current}
              />
            )}

            <section className="flex flex-col gap-3">
              <h2 className="font-bold text-sm" style={{ color: "var(--color-text)" }}>
                Add a session note
              </h2>
              <AddNoteForm
                swimmerId={swimmer.id}
                sessionId={state.sessionId}
                {...(categories !== undefined && { categories })}
              />
            </section>

            <a
              href={`/coach/swimmers/${swimmer.id}`}
              className="text-sm underline"
              style={{ color: "var(--color-link)" }}
            >
              ← Back to {swimmer.firstName}
            </a>
          </div>
        </main>
      </div>
    );
  }

  // ── Main form ─────────────────────────────────────────────────────────────────

  const startParentIds = selectedScreen
    ? new Set(
        selectedScreen.skills
          .filter(
            (skill) =>
              skill.parentSkillId === null &&
              selectedScreen.skills.some((other) => other.parentSkillId === skill.id),
          )
          .map((skill) => skill.id),
      )
    : new Set<string>();

  return (
    <div className="flex flex-col flex-1 min-h-screen">
      <main className="flex-1 px-page pt-6 pb-28">
        <div className="mx-auto max-w-content flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <a
              href={`/coach/swimmers/${swimmer.id}`}
              className="text-sm underline"
              style={{ color: "var(--color-link)" }}
            >
              ← {swimmer.firstName} {swimmer.lastName}
            </a>
            <h1 className="text-heading" style={{ color: "var(--color-text)" }}>
              Evaluate {swimmer.firstName}
            </h1>
          </div>

          {activeIssues.length > 0 && (
            <div
              role="alert"
              aria-live="polite"
              data-testid="evaluate-issues-summary"
              className="flex flex-col gap-1 text-sm"
              style={{ color: "var(--color-danger)" }}
            >
              <p className="font-semibold">
                {activeIssues.length} {activeIssues.length === 1 ? "thing needs" : "things need"} attention
              </p>
              {sessionLevelIssues.length > 0 && (
                <ul className="list-disc pl-5">
                  {sessionLevelIssues.map((issue, index) => (
                    <li key={`${issue.field}-${index}`} data-testid={`session-issue-${issue.field}`}>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {draftDeleteError !== null && (
            <div
              role="alert"
              data-testid="evaluate-draft-delete-error"
              className="flex items-start justify-between gap-3 text-sm"
              style={{ color: "var(--color-danger)" }}
            >
              <span>{draftDeleteError}</span>
              <button
                type="button"
                onClick={() => setDraftDeleteError(null)}
                className="font-semibold underline min-h-[36px] px-1"
                style={{ color: "var(--color-danger)" }}
              >
                Dismiss
              </button>
            </div>
          )}

          {state.status === "error" && activeIssues.length === 0 && (
            <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>
              {state.message}
            </p>
          )}

          {staleBanner && (
            <div
              role="alert"
              className="p-3 rounded border text-sm"
              style={{
                borderColor: "var(--color-danger)",
                color: "var(--color-text)",
                backgroundColor: "var(--color-background)",
              }}
              data-testid="evaluate-stale-banner"
            >
              This evaluation was edited elsewhere. Review and save again.
            </div>
          )}

          {deepLinkConflict !== null && (
            <div
              role="alertdialog"
              aria-labelledby="deep-link-conflict-title"
              className="flex flex-col gap-3 p-3 rounded border border-border text-sm text-text"
              data-testid="evaluate-deep-link-conflict"
            >
              <p id="deep-link-conflict-title">
                You have an unsaved {deepLinkConflict.storedScreenName} evaluation. Continue it, or start {deepLinkConflict.targetScreenName} at {deepLinkConflict.targetSkillName}?
              </p>
              <div className="flex gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={handleDeepLinkContinue}
                  className="font-semibold underline text-link min-h-[44px] px-1"
                >
                  Continue {deepLinkConflict.storedScreenName}
                </button>
                <button
                  type="button"
                  onClick={() => { void handleDeepLinkSwitch(); }}
                  className="underline text-text-secondary min-h-[44px] px-1"
                >
                  Start {deepLinkConflict.targetScreenName}
                </button>
              </div>
            </div>
          )}

          {!isEditMode && bannerDraft !== null && (
            <div
              role="alert"
              className="flex flex-col gap-2 p-3 rounded border border-border text-sm text-text"
            >
              <div className="flex items-center justify-between gap-3">
                <span>
                  You have a saved draft from {new Date(bannerDraft.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" })}. Resume it?
                </span>
                <div className="flex gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleResumeBannerDraft}
                    className="font-semibold underline text-link min-h-[44px] px-1"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBannerConfirm(true)}
                    className="underline text-text-secondary min-h-[44px] px-1"
                  >
                    Start fresh
                  </button>
                </div>
              </div>
              {showBannerConfirm && (
                <div className="flex items-center justify-between gap-3 pt-1 border-t border-border">
                  <span className="text-text-secondary">Delete this draft and start fresh?</span>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={handleStartFreshConfirmed}
                      className="font-semibold text-danger underline min-h-[44px] px-1"
                    >
                      Delete draft
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBannerConfirm(false)}
                      className="underline text-text-secondary min-h-[44px] px-1"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <form
            action={formAction}
            noValidate
            className="flex flex-col gap-6"
            onSubmit={handleFormSubmit}
          >
            <input type="hidden" name="bodyJson" value={bodyJson} />

            <SessionSetup
              draft={draft}
              screens={screens}
              onScreenChange={handleScreenChange}
              onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
              issues={sessionSetupIssues}
              {...(isEditMode && selectedScreen !== null && {
                screenLockedName: selectedScreen.name,
              })}
            />

            {/* Skills — card grid under sticky section tabs */}
            {selectedScreen !== null && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h2 className="font-bold text-sm" style={{ color: "var(--color-text)" }}>
                    Skills · {selectedScreen.name}
                  </h2>
                </div>

                <div className="relative">
                  <input
                    type="search"
                    placeholder="Search skills…"
                    value={skillSearch}
                    onChange={(event) => setSkillSearch(event.target.value)}
                    className="w-full border border-border rounded px-3 py-2 text-sm min-h-[44px] text-text"
                    style={{ backgroundColor: "transparent" }}
                  />
                  {searchResults.length > 0 && (
                    <ul
                      className="absolute z-10 w-full mt-1 rounded border border-border overflow-auto bg-background"
                      style={{ maxHeight: "240px" }}
                    >
                      {searchResults.map(({ skill, sectionName }) => {
                        const searchLabel = getDisambiguatedLabel(
                          skill,
                          searchResults.map((row) => row.skill),
                        );
                        return (
                          <li key={skill.id}>
                            <button
                              type="button"
                              onClick={() => jumpToSkill(skill, sectionName)}
                              className="w-full text-left px-3 py-2 text-sm text-text"
                            >
                              {searchLabel}
                              <span className="ml-2 text-xs text-text-secondary">
                                {sectionName}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {sectionGroups !== null ? (
                  <div id={DOM_IDS.ratings} className="flex flex-col gap-4">
                    {(() => {
                      const renderedSkillIds = new Set<string>();
                      return sectionGroups.map((section) => {
                        const count = sectionCounts.find((entry) => entry.name === section.name);
                        const open = openSections[section.name] ?? false;
                        return (
                          <CollapsibleSection
                            key={section.name}
                            name={section.name}
                            count={count?.count ?? 0}
                            completed={count?.completed ?? 0}
                            open={open}
                            onToggle={() =>
                              setOpenSections((prev) => ({ ...prev, [section.name]: !prev[section.name] }))
                            }
                            anchorId={`evaluate-section-${slugifySectionName(section.name)}`}
                          >
                            <div className={`${evaluateStyles.sectionPanel} grid grid-cols-1 tablet:grid-cols-2 gap-4`}>
                              {section.skills.map((skill) => {
                                const isFirstOccurrence = !renderedSkillIds.has(skill.id);
                                renderedSkillIds.add(skill.id);
                                // Only the first render of a shared skill
                                // carries the canonical `skill-<id>` anchor so
                                // validation jumps and deep links stay stable.
                                const anchorId = isFirstOccurrence
                                  ? `skill-${skill.id}`
                                  : `skill-${skill.id}--${slugifySectionName(section.name)}`;
                                const reactKey = `${section.name}:${skill.id}`;
                                if (startParentIds.has(skill.id)) {
                                  const components = selectedScreen.skills.filter(
                                    (other) => other.parentSkillId === skill.id,
                                  );
                                  return (
                                    <div key={reactKey} className="tablet:col-span-2">
                                      <StartGroupSection
                                        parent={skill}
                                        components={components}
                                        draftSkills={draft.skills}
                                        onChange={patchSkill}
                                        prevGrades={prevGrades}
                                        onMastery={handleMastery}
                                        masteredKey={recentMasteryKey}
                                        anchorId={anchorId}
                                      />
                                    </div>
                                  );
                                }
                                return renderSkill(skill, selectedScreen, {
                                  reactKey,
                                  anchorId,
                                  scope: section.skills,
                                });
                              })}
                              {/* Breathing pattern lives inside The swim on
                                  freestyle / butterfly (per the Oct 14 doc).
                                  Placed at the end of the section so it sits
                                  after the rhythmic-breathing row when the
                                  catalog has it, and still renders when a
                                  test fixture or sparse screen does not. */}
                              {section.name === "The swim" &&
                                (selectedScreen.screenSlug === "freestyle" ||
                                  selectedScreen.screenSlug === "butterfly") && (() => {
                                const breathingIssue = sessionSetupIssues.find(
                                  (issue) => issue.field === "breathingPattern",
                                );
                                return (
                                  <div className="tablet:col-span-2">
                                    <BreathingPatternField
                                      value={draft.breathingPattern}
                                      onChange={(next) =>
                                        setDraft((prev) => ({ ...prev, breathingPattern: next }))
                                      }
                                      {...(breathingIssue && { issue: breathingIssue })}
                                    />
                                  </div>
                                );
                              })()}
                            </div>
                          </CollapsibleSection>
                        );
                      });
                    })()}
                  </div>
                ) : (
                  // Fallback for screens without a SCREEN_SECTIONS entry: no
                  // collapsible headers, just a flat grid of every skill.
                  <section
                    id={DOM_IDS.ratings}
                    className="grid grid-cols-1 tablet:grid-cols-2 gap-4"
                  >
                    {selectedScreen.skills
                      .filter(
                        (skill) =>
                          !startParentIds.has(skill.id) &&
                          (skill.parentSkillId === null || !startParentIds.has(skill.parentSkillId ?? "")),
                      )
                      .map((skill) => renderSkill(skill, selectedScreen))}
                    {selectedScreen.skills
                      .filter((skill) => startParentIds.has(skill.id))
                      .map((parent) => (
                        <div key={parent.id} className="tablet:col-span-2">
                          <StartGroupSection
                            parent={parent}
                            components={selectedScreen.skills.filter(
                              (other) => other.parentSkillId === parent.id,
                            )}
                            draftSkills={draft.skills}
                            onChange={patchSkill}
                            prevGrades={prevGrades}
                          />
                        </div>
                      ))}
                  </section>
                )}
              </div>
            )}

            {ratingsIssue && (
              <p id={DOM_IDS.ratings + "-error"} className="text-xs" style={{ color: "var(--color-danger)" }}>
                {ratingsIssue.message}
              </p>
            )}

            <CoachingPriorityField
              value={draft.coachingPriority}
              onChange={(value) => setDraft((prev) => ({ ...prev, coachingPriority: value }))}
              suggestion={depSuggestion}
              slugToName={slugToName}
              {...(coachingPriorityIssue !== undefined && { issue: coachingPriorityIssue })}
            />

            {/* Sticky save bar. On phone the single column pushes the actions
                to the thumb line; on tablet they stay on the same row. The
                safe-area inset handles iOS home-indicator overlap. */}
            <div
              className="sticky bottom-0 left-0 right-0 -mx-page px-page py-3 border-t border-border bg-background flex items-center gap-3 flex-wrap"
              style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
            >
              <button
                type="submit"
                disabled={!submitEnabled}
                className="inline-flex items-center justify-center px-5 min-h-[48px] font-bold text-sm rounded-[var(--radius-button)] flex-1 tablet:flex-initial"
                style={{
                  backgroundColor: "var(--color-button-primary-background)",
                  color: "var(--color-button-primary-text)",
                  opacity: submitEnabled ? 1 : 0.5,
                  cursor: submitEnabled ? "pointer" : "not-allowed",
                }}
                data-testid="evaluate-submit-button"
              >
                {isPending ? "Saving..." : isEditMode ? "Save changes" : "Save evaluation"}
              </button>
              {!isEditMode && (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={draft.screenSlug === "" || draftSaveState === "saving"}
                  className="inline-flex items-center justify-center px-5 min-h-[48px] font-semibold text-sm rounded-[var(--radius-button)] border border-border text-text"
                >
                  Save as draft
                </button>
              )}
              {!isEditMode && (
                <AutosaveStatus state={draftSaveState} lastSavedAt={lastDraftSavedAt} />
              )}
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
