"use client";

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import { useSession } from "next-auth/react";

type PermissionMap = Record<string, boolean>;

interface PermissionsContextValue {
  permissions: PermissionMap;
  role: string;
  loading: boolean;
  /** Check if current user can perform action on module */
  can: (module: string, action: string) => boolean;
  /** Reload permissions (after admin changes them) */
  refresh: () => void;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  permissions: {},
  role: "GUEST",
  loading: true,
  can: () => false,
  refresh: () => {},
});

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const [permissions, setPermissions] = useState<PermissionMap>({});
  const [role, setRole] = useState("GUEST");
  const [loading, setLoading] = useState(true);

  const fetchPermissions = useCallback(async () => {
    try {
      const res = await fetch("/api/me/permissions");
      if (res.ok) {
        const data = await res.json();
        setPermissions(data.permissions ?? {});
        setRole(data.role ?? "GUEST");
      }
    } catch {
      setPermissions({});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "loading") return;
    let active = true;
    fetch("/api/me/permissions")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setPermissions(data.permissions ?? {});
        setRole(data.role ?? "GUEST");
      })
      .catch(() => {
        if (active) setPermissions({});
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, session, fetchPermissions]);

  const can = (module: string, action: string): boolean => {
    const userRole = (session?.user as { role?: string } | undefined)?.role;
    if (
      userRole === "SUPER_ADMIN" ||
      userRole === "CHTE_ADMIN" ||
      userRole === "COLLEGE_ADMIN"
    ) {
      return true;
    }
    return permissions[`${module}.${action}`] === true;
  };

  return (
    <PermissionsContext.Provider value={{ permissions, role, loading, can, refresh: fetchPermissions }}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions() {
  return useContext(PermissionsContext);
}
