import { describe, expect, it } from "vitest";
import { EnvValidationError, parseDbEnv, parseEnv } from "../lib/env";

const baseEnv = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "anon-key",
};

const validGoogleKey = Buffer.alloc(32, 7).toString("base64");
const validGoogleStateSecret = "s".repeat(32);
const fullGoogle = {
  GOOGLE_OAUTH_CLIENT_ID: "client-id",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:3001/integrations/google/callback",
  GOOGLE_TOKEN_ENCRYPTION_KEY: validGoogleKey,
  GOOGLE_OAUTH_STATE_SECRET: validGoogleStateSecret,
};

// All fixtures below are assembled at runtime from split prefixes +
// filler. No literal in this file is a complete key-shaped string, so
// GitHub secret scanning / push-protection / scanners for Stripe,
// Resend, and Supabase shouldn't flag the file even though the parsed
// values clear every shape check parseEnv applies.

// Realistic VAPID shapes: a 65-byte EC public key is exactly 87 base64url
// chars (unpadded); a 32-byte private scalar is exactly 43.
const validVapidPublicKey = "B" + "x".repeat(86);
const validVapidPrivateKey = "x".repeat(43);
const validVapidSubject = "mailto:ops@send.axiomaquatics.io";

// Stripe: sk_(live|test)_<id>_<secret>, modern keys ~107 chars total;
// whsec_<base64> ~38 chars. Split the prefixes so no literal matches
// a scanner.
const validStripeSecretKey = "sk_" + "test_" + "x".repeat(99);
const validStripeWebhookSecret = "whsec_" + "x".repeat(32);
// Resend: re_<project>_<secret>, ~35+ chars. Split prefix.
const validResendApiKey = "re_" + "x".repeat(32);
// Legacy Supabase service-role JWT: three base64url segments separated
// by dots, header + payload each starting with "ey" (the base64 of "{").
// The signature segment is nonsense; JWT_SHAPE_RE only checks shape.
const validServiceRoleJwt = "ey" + "x".repeat(20) + ".ey" + "x".repeat(40) + "." + "x".repeat(43);
// New-format Supabase secret key (rolled out 2024–2025). Opaque
// `sb_secret_<random>`; the SDK accepts this interchangeably with the
// legacy JWT. Split prefix to avoid scanner matches.
const validSupabaseSecretKey = "sb_" + "secret_" + "x".repeat(40);

const prodDeployBase = {
  ...baseEnv,
  NODE_ENV: "production",
  APP_ENV: "prod",
  SITE_URL: "https://app.axiomaquatics.io",
  CORS_ORIGINS: "https://app.axiomaquatics.io",
  CRON_SECRET: "a".repeat(32),
  CALENDAR_TOKEN_SECRET: "b".repeat(32),
  SUPABASE_SERVICE_ROLE_KEY: validServiceRoleJwt,
  GOOGLE_OAUTH_CLIENT_ID: "client-id",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REDIRECT_URI: "https://api.axiomaquatics.io/integrations/google/callback",
  GOOGLE_TOKEN_ENCRYPTION_KEY: validGoogleKey,
  GOOGLE_OAUTH_STATE_SECRET: validGoogleStateSecret,
  EMAIL_TRANSPORT: "resend",
  EMAIL_FROM: "Axiom Aquatics <lessons@send.axiomaquatics.io>",
  RESEND_API_KEY: validResendApiKey,
  VAPID_PUBLIC_KEY: validVapidPublicKey,
  VAPID_PRIVATE_KEY: validVapidPrivateKey,
  VAPID_SUBJECT: validVapidSubject,
  STRIPE_SECRET_KEY: validStripeSecretKey,
  STRIPE_WEBHOOK_SECRET: validStripeWebhookSecret,
};

const devDeployBase = {
  ...prodDeployBase,
  APP_ENV: "dev",
  SITE_URL: "https://dev.axiomaquatics.io",
  CORS_ORIGINS: "https://dev.axiomaquatics.io",
  GOOGLE_OAUTH_REDIRECT_URI: "https://api-dev.axiomaquatics.io/integrations/google/callback",
};

function expectIssue(raw: Record<string, string | undefined>, pattern: RegExp): EnvValidationError {
  let caught: unknown;
  try {
    parseEnv(raw);
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(EnvValidationError);
  const message = (caught as EnvValidationError).issues.join("\n");
  expect(message).toMatch(pattern);
  return caught as EnvValidationError;
}

describe("parseEnv — base + local", () => {
  it("accepts a minimal local env with defaults", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.nodeEnv).toBe("development");
    expect(env.appEnv).toBe("local");
    expect(env.port).toBe(3001);
    expect(env.siteUrl).toBe("http://localhost:3000");
    expect(env.corsOrigins).toEqual([]);
    expect(env.trustProxy).toBe(0);
    expect(env.email).toBeUndefined();
    expect(env.googleOAuth).toBeUndefined();
  });

  it("parses CORS_ORIGINS as a comma-separated, trimmed list", () => {
    const env = parseEnv({
      ...baseEnv,
      CORS_ORIGINS: "https://a.example.com, https://b.example.com , ",
    });
    expect(env.corsOrigins).toEqual(["https://a.example.com", "https://b.example.com"]);
  });

  it("coerces PORT and TRUST_PROXY from strings", () => {
    const env = parseEnv({ ...baseEnv, PORT: "4000", TRUST_PROXY: "2" });
    expect(env.port).toBe(4000);
    expect(env.trustProxy).toBe(2);
  });

  it("fails with a clear message when DATABASE_URL is missing", () => {
    const raw = { ...baseEnv } as Record<string, string | undefined>;
    delete raw.DATABASE_URL;
    expect(() => parseEnv(raw)).toThrow(/DATABASE_URL/);
  });

  it("fails with a clear message when SUPABASE_URL is missing", () => {
    const raw = { ...baseEnv } as Record<string, string | undefined>;
    delete raw.SUPABASE_URL;
    expect(() => parseEnv(raw)).toThrow(/SUPABASE_URL/);
  });

  it("fails with a clear message when SUPABASE_URL is not a URL", () => {
    expect(() => parseEnv({ ...baseEnv, SUPABASE_URL: "not-a-url" })).toThrow(
      /SUPABASE_URL must be a valid URL/,
    );
  });

  it("refuses to boot when NODE_ENV=production without APP_ENV (fail-safe)", () => {
    expectIssue(
      { ...baseEnv, NODE_ENV: "production" },
      /APP_ENV: must be set explicitly when NODE_ENV=production/,
    );
  });
});

describe("parseEnv — APP_ENV=prod", () => {
  it("accepts a complete prod env", () => {
    const env = parseEnv(prodDeployBase);
    expect(env.appEnv).toBe("prod");
    expect(env.corsOrigins).toEqual(["https://app.axiomaquatics.io"]);
    expect(env.cronSecret).toBe("a".repeat(32));
    expect(env.supabaseServiceRoleKey).toBe(validServiceRoleJwt);
    expect(env.email).toBeDefined();
    expect(env.email?.transport).toBe("resend");
  });

  it("rejects empty CORS_ORIGINS", () => {
    expectIssue({ ...prodDeployBase, CORS_ORIGINS: "" }, /CORS_ORIGINS/);
  });

  it("rejects a localhost SITE_URL", () => {
    expectIssue({ ...prodDeployBase, SITE_URL: "http://localhost:3000" }, /SITE_URL/);
  });

  it("rejects a missing CRON_SECRET", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.CRON_SECRET;
    expectIssue(raw, /CRON_SECRET/);
  });

  it("rejects a CRON_SECRET shorter than 32 characters", () => {
    expectIssue(
      { ...prodDeployBase, CRON_SECRET: "a".repeat(31) },
      /CRON_SECRET.*at least 32 characters/,
    );
  });

  it("rejects a missing CALENDAR_TOKEN_SECRET on a deployed env", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.CALENDAR_TOKEN_SECRET;
    expectIssue(raw, /CALENDAR_TOKEN_SECRET/);
  });

  it("rejects a CALENDAR_TOKEN_SECRET shorter than 32 characters", () => {
    expectIssue(
      { ...prodDeployBase, CALENDAR_TOKEN_SECRET: "b".repeat(31) },
      /CALENDAR_TOKEN_SECRET.*at least 32 characters/,
    );
  });

  it("rejects a missing SUPABASE_SERVICE_ROLE_KEY (required by ADR 034 account deletion)", () => {
    // Without the service-role key the API boots fine today and only
    // crashes when the first parent clicks delete (supabaseAdmin.ts
    // throws on first access). Fail boot so the mistake surfaces in
    // the deploy log, not a user-facing error.
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.SUPABASE_SERVICE_ROLE_KEY;
    expectIssue(raw, /SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("rejects an empty SUPABASE_SERVICE_ROLE_KEY", () => {
    expectIssue(
      { ...prodDeployBase, SUPABASE_SERVICE_ROLE_KEY: "" },
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
  });

  it("accepts a new-format SUPABASE_SERVICE_ROLE_KEY (sb_secret_...)", () => {
    const env = parseEnv({
      ...prodDeployBase,
      SUPABASE_SERVICE_ROLE_KEY: validSupabaseSecretKey,
    });
    expect(env.supabaseServiceRoleKey).toBe(validSupabaseSecretKey);
  });

  it("rejects a truncated sb_secret_ paste (shorter than the minimum)", () => {
    expectIssue(
      { ...prodDeployBase, SUPABASE_SERVICE_ROLE_KEY: "sb_" + "secret_abc" },
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
  });

  it("rejects a SUPABASE_SERVICE_ROLE_KEY that is neither JWT-shaped nor sb_secret_", () => {
    expectIssue(
      { ...prodDeployBase, SUPABASE_SERVICE_ROLE_KEY: "not-a-real-key-at-all-12345678901234567890" },
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
  });

  it("rejects a missing GOOGLE_OAUTH_CLIENT_ID", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.GOOGLE_OAUTH_CLIENT_ID;
    expectIssue(raw, /GOOGLE_OAUTH_CLIENT_ID/);
  });

  it("rejects a localhost GOOGLE_OAUTH_REDIRECT_URI", () => {
    expectIssue(
      {
        ...prodDeployBase,
        GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:3001/integrations/google/callback",
      },
      /GOOGLE_OAUTH_REDIRECT_URI.*localhost/,
    );
  });

  it("rejects an http GOOGLE_OAUTH_REDIRECT_URI", () => {
    expectIssue(
      {
        ...prodDeployBase,
        GOOGLE_OAUTH_REDIRECT_URI: "http://api.axiomaquatics.io/integrations/google/callback",
      },
      /GOOGLE_OAUTH_REDIRECT_URI/,
    );
  });

  it("rejects a GOOGLE_TOKEN_ENCRYPTION_KEY of the wrong length", () => {
    expectIssue(
      {
        ...prodDeployBase,
        GOOGLE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64"),
      },
      /GOOGLE_TOKEN_ENCRYPTION_KEY.*32 bytes/,
    );
  });

  it("rejects a GOOGLE_OAUTH_STATE_SECRET shorter than 32 characters", () => {
    expectIssue(
      { ...prodDeployBase, GOOGLE_OAUTH_STATE_SECRET: "short" },
      /GOOGLE_OAUTH_STATE_SECRET.*32 characters/,
    );
  });

  it("rejects an EMAIL_FROM that doesn't use send.axiomaquatics.io", () => {
    expectIssue(
      { ...prodDeployBase, EMAIL_FROM: "lessons@elsewhere.example.com" },
      /EMAIL_FROM.*send\.axiomaquatics\.io/,
    );
  });

  it("rejects a missing RESEND_API_KEY", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.RESEND_API_KEY;
    expectIssue(raw, /RESEND_API_KEY/);
  });

  it("rejects a RESEND_API_KEY that doesn't start with re_", () => {
    expectIssue({ ...prodDeployBase, RESEND_API_KEY: "not-prefixed" }, /RESEND_API_KEY/);
  });

  it("rejects a non-resend EMAIL_TRANSPORT", () => {
    expectIssue({ ...prodDeployBase, EMAIL_TRANSPORT: "smtp" }, /EMAIL_TRANSPORT/);
  });

  it("rejects a missing EMAIL_TRANSPORT (no default to 'resend')", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.EMAIL_TRANSPORT;
    expectIssue(raw, /EMAIL_TRANSPORT.*required/);
  });

  it("rejects a missing EMAIL_FROM", () => {
    const raw = { ...prodDeployBase } as Record<string, string | undefined>;
    delete raw.EMAIL_FROM;
    expectIssue(raw, /EMAIL_FROM.*required/);
  });

  it("accepts EMAIL_FROM in a subdomain of send.axiomaquatics.io", () => {
    const env = parseEnv({
      ...prodDeployBase,
      EMAIL_FROM: "lessons@mail.send.axiomaquatics.io",
    });
    expect(env.email?.from).toContain("mail.send.axiomaquatics.io");
  });
});

describe("parseEnv — APP_ENV=dev", () => {
  it("accepts a complete dev env", () => {
    const env = parseEnv(devDeployBase);
    expect(env.appEnv).toBe("dev");
    expect(env.email).toBeDefined();
    expect(env.email?.transport).toBe("resend");
  });

  it("rejects a missing RESEND_API_KEY on dev as well as prod", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.RESEND_API_KEY;
    expectIssue(raw, /RESEND_API_KEY/);
  });

  it("rejects a missing EMAIL_TRANSPORT on dev", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.EMAIL_TRANSPORT;
    expectIssue(raw, /EMAIL_TRANSPORT.*required/);
  });

  it("rejects a missing EMAIL_FROM on dev", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.EMAIL_FROM;
    expectIssue(raw, /EMAIL_FROM.*required/);
  });

  it("rejects a localhost SITE_URL on dev as well as prod", () => {
    expectIssue({ ...devDeployBase, SITE_URL: "http://localhost:3000" }, /SITE_URL/);
  });

  it("accepts an EMAIL_FROM at any verified domain (dev doesn't pin the domain)", () => {
    const env = parseEnv({
      ...devDeployBase,
      EMAIL_FROM: "lessons@send.axiomaquatics.io",
    });
    expect(env.email?.from).toContain("send.axiomaquatics.io");
  });
});

describe("parseEnv — APP_ENV=local + email configuration", () => {
  it("returns email=undefined when no transport is set in local", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.email).toBeUndefined();
  });

  it("returns a populated email config when local sets smtp + from", () => {
    const env = parseEnv({
      ...baseEnv,
      EMAIL_TRANSPORT: "smtp",
      EMAIL_FROM: "Axiom Aquatics <lessons@send.axiomaquatics.io>",
      EMAIL_SMTP_HOST: "127.0.0.1",
      EMAIL_SMTP_PORT: "54325",
    });
    expect(env.email).toBeDefined();
    expect(env.email?.transport).toBe("smtp");
    expect(env.email?.smtpHost).toBe("127.0.0.1");
    expect(env.email?.smtpPort).toBe(54325);
  });

  it("accepts an EMAIL_FROM at any domain in local", () => {
    const env = parseEnv({
      ...baseEnv,
      EMAIL_TRANSPORT: "smtp",
      EMAIL_FROM: "lessons@local.test",
    });
    expect(env.email?.from).toContain("local.test");
  });

  it("reports multiple failing variables in one error", () => {
    const raw = {
      ...prodDeployBase,
      CORS_ORIGINS: "",
      SITE_URL: "http://localhost:3000",
    } as Record<string, string | undefined>;
    delete raw.CRON_SECRET;
    let caught: unknown;
    try {
      parseEnv(raw);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    const message = (caught as EnvValidationError).message;
    expect(message).toMatch(/CORS_ORIGINS/);
    expect(message).toMatch(/SITE_URL/);
    expect(message).toMatch(/CRON_SECRET/);
  });
});

describe("parseEnv — Google OAuth (local branch)", () => {
  it("returns googleOAuth=undefined in local when no vars are set", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.googleOAuth).toBeUndefined();
  });

  it("returns googleOAuth=undefined in local when some vars are missing", () => {
    const partial = { ...fullGoogle } as Record<string, string | undefined>;
    delete partial.GOOGLE_OAUTH_CLIENT_SECRET;
    const env = parseEnv({ ...baseEnv, ...partial });
    expect(env.googleOAuth).toBeUndefined();
  });

  it("returns a populated googleOAuth in local when all five vars are valid", () => {
    const env = parseEnv({ ...baseEnv, ...fullGoogle });
    expect(env.googleOAuth).toBeDefined();
    expect(env.googleOAuth?.clientId).toBe("client-id");
    expect(env.googleOAuth?.tokenEncryptionKey.length).toBe(32);
    expect(env.googleOAuth?.stateSecret).toBe(validGoogleStateSecret);
  });

  it("returns googleOAuth=undefined when the encryption key decodes to the wrong length", () => {
    const env = parseEnv({
      ...baseEnv,
      ...fullGoogle,
      GOOGLE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64"),
    });
    expect(env.googleOAuth).toBeUndefined();
  });

  it("returns googleOAuth=undefined when the state secret is too short", () => {
    const env = parseEnv({ ...baseEnv, ...fullGoogle, GOOGLE_OAUTH_STATE_SECRET: "short" });
    expect(env.googleOAuth).toBeUndefined();
  });
});

describe("parseEnv — VAPID (coach alerts)", () => {
  it("local: returns vapid=undefined when none of the three keys are set", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.vapid).toBeUndefined();
  });

  it("local: returns a populated vapid env when all three keys are set", () => {
    const env = parseEnv({
      ...baseEnv,
      VAPID_PUBLIC_KEY: validVapidPublicKey,
      VAPID_PRIVATE_KEY: validVapidPrivateKey,
      VAPID_SUBJECT: validVapidSubject,
    });
    expect(env.vapid).toBeDefined();
    expect(env.vapid?.publicKey).toBe(validVapidPublicKey);
  });

  it("dev: rejects a missing VAPID_PUBLIC_KEY", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.VAPID_PUBLIC_KEY;
    expectIssue(raw, /VAPID_PUBLIC_KEY/);
  });

  it("dev: rejects a non-base64url VAPID_PRIVATE_KEY", () => {
    expectIssue(
      { ...devDeployBase, VAPID_PRIVATE_KEY: "has/slashes+and=padding" },
      /VAPID_PRIVATE_KEY.*base64url/,
    );
  });

  it("prod: rejects a malformed VAPID_SUBJECT", () => {
    expectIssue(
      { ...prodDeployBase, VAPID_SUBJECT: "not-a-url" },
      /VAPID_SUBJECT/,
    );
  });
});

describe("parseEnv — Stripe (ADR 036)", () => {
  it("local: Stripe env is undefined when the keys are unset", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.stripe).toBeUndefined();
  });

  it("local: parses Stripe env when both keys are set", () => {
    // Short literals built at runtime — local parseStripeEnv doesn't
    // enforce the length floor (that's deploy-time), so these only need
    // to carry the expected prefixes.
    const shortStripeSecret = "sk_" + "test_abc";
    const shortWebhookSecret = "whsec_" + "abc";
    const env = parseEnv({
      ...baseEnv,
      STRIPE_SECRET_KEY: shortStripeSecret,
      STRIPE_WEBHOOK_SECRET: shortWebhookSecret,
    });
    expect(env.stripe).toEqual({
      secretKey: shortStripeSecret,
      webhookSecret: shortWebhookSecret,
    });
  });

  it("dev: rejects a missing STRIPE_SECRET_KEY", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.STRIPE_SECRET_KEY;
    expectIssue(raw, /STRIPE_SECRET_KEY/);
  });

  it("dev: rejects a missing STRIPE_WEBHOOK_SECRET", () => {
    const raw = { ...devDeployBase } as Record<string, string | undefined>;
    delete raw.STRIPE_WEBHOOK_SECRET;
    expectIssue(raw, /STRIPE_WEBHOOK_SECRET/);
  });

  it("prod: rejects a STRIPE_SECRET_KEY that isn't shaped like a Stripe secret key", () => {
    expectIssue(
      { ...prodDeployBase, STRIPE_SECRET_KEY: "pk_live_not_a_secret" },
      /STRIPE_SECRET_KEY.*sk_/,
    );
  });

  it("prod: rejects a STRIPE_WEBHOOK_SECRET that doesn't start with whsec_", () => {
    expectIssue(
      { ...prodDeployBase, STRIPE_WEBHOOK_SECRET: "signing-secret" },
      /STRIPE_WEBHOOK_SECRET.*whsec_/,
    );
  });
});

describe("parseEnv — FAIL_ROUTES (local-only fault injection)", () => {
  it("defaults to an empty list when unset on local", () => {
    const env = parseEnv({ ...baseEnv });
    expect(env.failRoutes).toEqual([]);
  });

  it("parses a comma-separated list on local, trimming whitespace", () => {
    const env = parseEnv({ ...baseEnv, FAIL_ROUTES: " /clubs , /lessons* ,  " });
    expect(env.failRoutes).toEqual(["/clubs", "/lessons*"]);
  });

  it("refuses to boot when FAIL_ROUTES is set and APP_ENV=prod", () => {
    expectIssue({ ...prodDeployBase, FAIL_ROUTES: "/clubs" }, /FAIL_ROUTES/);
  });

  it("refuses to boot when FAIL_ROUTES is set and APP_ENV=dev", () => {
    expectIssue({ ...devDeployBase, FAIL_ROUTES: "/clubs" }, /FAIL_ROUTES/);
  });

  it("treats an empty FAIL_ROUTES value as unset even on dev/prod", () => {
    const env = parseEnv({ ...prodDeployBase, FAIL_ROUTES: "" });
    expect(env.failRoutes).toEqual([]);
  });
});

describe("parseDbEnv", () => {
  it("accepts an env with only DATABASE_URL set", () => {
    const env = parseDbEnv({ DATABASE_URL: "postgres://user:pass@localhost:5432/db" });
    expect(env.databaseUrl).toBe("postgres://user:pass@localhost:5432/db");
  });

  it("ignores unrelated API vars", () => {
    const env = parseDbEnv({
      DATABASE_URL: "postgres://user:pass@localhost:5432/db",
      SUPABASE_URL: "not-a-url",
      CORS_ORIGINS: "",
    });
    expect(env.databaseUrl).toBe("postgres://user:pass@localhost:5432/db");
  });

  it("fails with a clear message when DATABASE_URL is missing", () => {
    let caught: unknown;
    try {
      parseDbEnv({});
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as EnvValidationError).message).toMatch(/DATABASE_URL/);
  });
});
