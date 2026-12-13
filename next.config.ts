import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// Next/React dev tooling needs eval; production keeps scripts to 'self' + inline
// bootstrap that Next emits. No nonce is used, so 'unsafe-inline' stays for script-src.
const scriptSrc = isProduction
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
const contentSecurityPolicy = [
  "default-src 'self'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Same-origin fetch and the SSE chat stream are covered by 'self'.
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  // 'self' (not 'none'): the version page embeds same-origin PDF previews in iframes
  // (before/after). External framing stays blocked.
  "frame-ancestors 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // SAMEORIGIN (not DENY): same-origin PDF/tab previews must be framable by our own
  // pages; external framing remains blocked.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // HSTS is only meaningful (and only honoured) over HTTPS in production.
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  outputFileTracingRoot: process.cwd(),
  experimental: {
    // Route handlers stream SSE responses; keep the default runtime.
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
