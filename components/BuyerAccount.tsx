"use client";

import { ClerkProvider, UserButton, useAuth, useClerk } from "@clerk/nextjs";
import React, { useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

const BuyerAuthContext = React.createContext(false);

export function BuyerAccountProvider({ publishableKey, children }: { publishableKey?: string; children: ReactNode }) {
  if (!publishableKey) return children;
  return <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
    <BuyerAuthContext.Provider value={true}>
      <ReloadOnAccountChange />
      {children}
    </BuyerAuthContext.Provider>
  </ClerkProvider>;
}

function ReloadOnAccountChange() {
  const { isLoaded, sessionId } = useAuth();
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded) return;
    if (previous.current !== undefined && previous.current !== sessionId) window.location.reload();
    previous.current = sessionId;
  }, [isLoaded, sessionId]);
  return null;
}

function AccountMenu() {
  const { isSignedIn } = useAuth();
  return isSignedIn ? <UserButton /> : null;
}

export function BuyerAccountMenu() {
  return useContext(BuyerAuthContext) ? <AccountMenu /> : null;
}

export function BuyerSignInButton({ prepare }: { prepare: () => Promise<boolean> }) {
  const clerk = useClerk();
  const { isLoaded } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function signIn() {
    setBusy(true);
    setError(false);
    try {
      if (await prepare()) await clerk.redirectToSignIn({ redirectUrl: window.location.origin + "/?resume=review" });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p className="paint-note" role="alert">Sign-in could not open. Try again.</p>}
    <button type="button" className="paint-primary" onClick={signIn} disabled={busy || !isLoaded}>
      Sign in to save my draft
    </button>
  </>;
}
