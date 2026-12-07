export function buyerPublishableKey() {
  if (process.env.CLERK_SECRET_KEY?.trim()) return process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || undefined;
}

export function buyerAuthEnabled() {
  return Boolean(buyerPublishableKey());
}
