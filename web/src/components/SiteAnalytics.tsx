"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

// The feed keeps what someone typed in its search box in the address, so only
// the page itself is reported.
const pathOnly = (event: BeforeSendEvent) => ({
  ...event,
  url: event.url.split(/[?#]/)[0],
});

export function SiteAnalytics() {
  return <Analytics beforeSend={pathOnly} />;
}
