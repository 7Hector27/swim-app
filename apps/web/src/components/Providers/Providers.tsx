"use client";

import { createContext, useContext } from "react";
import { ThemeProvider } from "next-themes";

import type { SessionState } from "@/lib/sessionState";

interface SessionContextValue {
  isSignedIn: boolean;
  sessionState: SessionState;
  userName: string | null;
  role: "coach" | "parent" | null;
  isViewer: boolean;
}

const SessionContext = createContext<SessionContextValue>({
  isSignedIn: false,
  sessionState: "none",
  userName: null,
  role: null,
  isViewer: false,
});

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}

export default function Providers({
  children,
  isSignedIn,
  sessionState = isSignedIn ? "active" : "none",
  userName,
  role,
  isViewer,
}: {
  children: React.ReactNode;
  isSignedIn: boolean;
  sessionState?: SessionState;
  userName: string | null;
  role: "coach" | "parent" | null;
  isViewer: boolean;
}) {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="light"
      enableSystem={false}
      storageKey="axiom-theme"
    >
      <SessionContext.Provider value={{ isSignedIn, sessionState, userName, role, isViewer }}>
        {children}
      </SessionContext.Provider>
    </ThemeProvider>
  );
}
