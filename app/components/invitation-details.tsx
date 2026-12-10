"use client";

import { useEffect, useState } from "react";
import { invitationDetails } from "../actions/organizations";
import { translations } from "@/src/lib/translations";
import type { InvitationDetails as Details } from "@/src/services/organizations";
import { useLocale } from "./locale-provider";

export function useInvitationDetails(value: string) {
  const [result, setResult] = useState<{ value: string; details: Details }>();
  useEffect(() => {
    if (!value) return;
    let active = true;
    invitationDetails(value).then((details) => {
      if (active) setResult({ value, details });
    }).catch((error: unknown) => {
      console.error("Invitation lookup failed:", error);
      if (active) setResult({ value, details: { status: "error" } });
    });
    return () => { active = false; };
  }, [value]);
  return value && result?.value === value ? result.details : null;
}

export function InvitationDetails({ details }: { details: Details | null }) {
  const text = translations[useLocale()];
  if (!details) return <p className="mt-3 text-sm">{text.invitationChecking}</p>;
  const message = details.status === "expired" ? text.invitationStatusExpired
    : details.status === "revoked" ? text.invitationStatusRevoked
    : details.status === "accepted" ? text.invitationStatusAccepted
    : details.status === "invalid" ? text.invitationInvalid
    : details.status === "error" ? text.invitationLookupError : null;
  return <div className="mt-3 text-sm">
    {"organizationName" in details && <p className="font-semibold">{text.invitationForOrganization}: {details.organizationName}</p>}
    {message && <p role="alert" className="mt-1 text-red-800">{message}</p>}
  </div>;
}
