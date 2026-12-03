"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

export type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;

type State =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "error"; message: string }
  | { status: "ready"; me: Me };

const CurrentUserContext = createContext<Me | null>(null);

/**
 * Once Convex accepts the Clerk session, create or refresh the user's row,
 * then hand the profile to the app. The role here only shapes the UI;
 * Convex checks it again on every call.
 */
export function useProvisionedUser(): State {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const ensureUser = useMutation(api.users.ensureCurrentUser);
  const [provisioned, setProvisioned] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    ensureUser({})
      .then(() => !cancelled && setProvisioned(true))
      .catch(() => !cancelled && setError("We couldn't set up your account. Reload to try again."));
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, ensureUser]);

  const me = useQuery(api.users.me, isAuthenticated && provisioned ? {} : "skip");

  if (error) return { status: "error", message: error };
  if (isLoading) return { status: "loading" };
  if (!isAuthenticated) return { status: "signed-out" };
  if (!me) return { status: "loading" };
  return { status: "ready", me };
}

export function CurrentUserProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <CurrentUserContext.Provider value={me}>{children}</CurrentUserContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(CurrentUserContext);
  if (!me) throw new Error("useMe must be used inside the signed-in app layout");
  return me;
}
