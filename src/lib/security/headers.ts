const cspDirectives = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https: blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: https:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "connect-src 'self' https: wss:",
  "object-src 'none'",
];

function buildSecurityHeaders(): Record<string, string> {
  const csp = cspDirectives.join("; ");
  const reportUri = process.env["CSP_REPORT_URI"];
  const reportOnly = process.env["CSP_REPORT_ONLY"] === "1";
  const cspWithReport = reportUri ? `${csp}; report-uri ${reportUri}` : csp;
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(self), payment=(self), usb=(), magnetometer=(), gyroscope=(), accelerometer=()",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "Content-Security-Policy": cspWithReport,
  };
  if (reportOnly) {
    headers["Content-Security-Policy-Report-Only"] = cspWithReport;
  }
  return headers;
}

export const SECURITY_HEADERS: Record<string, string> = buildSecurityHeaders();

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
