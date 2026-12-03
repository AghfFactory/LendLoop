import type { AuthConfig } from "convex/server";

// Convex accepts Clerk session tokens issued from the "convex" JWT template.
// CLERK_JWT_ISSUER_DOMAIN is set on the Convex deployment (npx convex env set),
// e.g. https://your-app.clerk.accounts.dev
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
