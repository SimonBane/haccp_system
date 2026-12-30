"use client";

import { useEffect } from "react";
import { hasOpenedApp } from "@/lib/auth/leave-app";

/** A session that ran out leads here without a page load, and the last person's screens are still kept. */
export function FreshSignIn() {
  useEffect(() => {
    if (hasOpenedApp()) window.location.reload();
  }, []);

  return null;
}
