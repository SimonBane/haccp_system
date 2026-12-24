export type PushRowState = "hidden" | "turn_on" | "install_first" | "blocked";

export function pushRowState({
  configured,
  supported,
  isIos,
  isStandalone,
  permission,
  registrationFailed,
}: {
  configured: boolean;
  supported: boolean;
  isIos: boolean;
  isStandalone: boolean;
  permission: NotificationPermission | null;
  /** The last attempt, not one still running: the row would flash on every load. */
  registrationFailed: boolean;
}): PushRowState {
  if (!configured) {
    return "hidden";
  }
  // Before `supported`: Safari offers push only in the installed app.
  if (isIos && !isStandalone) {
    return "install_first";
  }
  if (!supported) {
    return "hidden";
  }

  switch (permission) {
    case "default":
      return "turn_on";
    case "denied":
      return "blocked";
    case "granted":
      return registrationFailed ? "turn_on" : "hidden";
    default:
      return "hidden";
  }
}

export function isIosDevice({
  userAgent,
  maxTouchPoints,
}: {
  userAgent: string;
  maxTouchPoints: number;
}): boolean {
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (userAgent.includes("Macintosh") && maxTouchPoints > 1)
  );
}
