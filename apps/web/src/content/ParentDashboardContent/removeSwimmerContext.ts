"use client";

import { createContext, useContext } from "react";

export interface RemoveSwimmerRequest {
  id: string;
  firstName: string;
  // Gets keyboard focus back if the pop-up closes without removing anyone.
  trigger: HTMLElement | null;
}

type OpenRemoveSwimmer = (request: RemoveSwimmerRequest) => void;

export const RemoveSwimmerContext = createContext<OpenRemoveSwimmer>(() => {});

export function useRemoveSwimmer(): OpenRemoveSwimmer {
  return useContext(RemoveSwimmerContext);
}
