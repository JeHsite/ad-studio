"use client";

import { useEffect, useState } from "react";

export interface Me {
  id: string;
  name: string;
  email: string;
  role: "owner" | "staff" | "client";
  business_id: string | null;
}

let cache: Promise<Me | null> | null = null;

/** המשתמש המחובר (נטען פעם אחת לכל הדף). undefined = עוד טוען */
export function useMe(): Me | null | undefined {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    cache ??= fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { user: Me | null }) => d.user)
      .catch(() => null);
    let live = true;
    cache.then((u) => live && setMe(u));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

/** בעל עסק (לא הסוכנות). בזמן טעינה: לא */
export const isClient = (me: Me | null | undefined) => me?.role === "client";
