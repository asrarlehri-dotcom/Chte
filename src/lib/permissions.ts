import { prisma } from "@/lib/prisma";
import {
  MODULES,
  ACTIONS,
  ROLES,
  ModuleKey,
  ActionKey,
  RoleKey,
} from "@/lib/permissions-constants";
import { buildDefaultMatrixForRole, ALL_ACTION_KEYS } from "@/lib/role-matrix";

export { MODULES, ACTIONS, ROLES };
export type { ModuleKey, ActionKey, RoleKey };

const FULL_GOVERNANCE_ROLES = new Set<string>([
  ROLES.SUPER_ADMIN,
  ROLES.CHTE_ADMIN,
  ROLES.COLLEGE_ADMIN,
]);

export function collegePermsSettingKey(collegeId: string) {
  return `COLLEGE_ROLE_PERMS_${collegeId}`;
}

export function collegeCustomRolesSettingKey(collegeId?: string | null) {
  return collegeId ? `COLLEGE_CUSTOM_ROLES_${collegeId}` : "GLOBAL_CUSTOM_ROLES";
}

export async function getCollegeRoleOverrides(
  collegeId?: string | null
): Promise<Record<string, Record<string, boolean>>> {
  if (!collegeId) return {};
  try {
    const rec = await prisma.systemSetting.findUnique({
      where: { key: collegePermsSettingKey(collegeId) },
    });
    if (!rec?.value) return {};
    const parsed = JSON.parse(rec.value);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, Record<string, boolean>>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Resolves whether a role has permission for (module, action).
 * Resolution order:
 * 1. SUPER_ADMIN, CHTE_ADMIN, COLLEGE_ADMIN -> always true
 * 2. Per-College Role Override (saved by College Admin in Role Permissions Matrix)
 * 3. Global RolePermission row in database (saved by CHTE / central admin)
 * 4. Institutional Role Defaults (Principal, Vice Principal, Controller, BS Coordinator, Accounts Officer, Superintendent, EB Branch, Faculty)
 */
export async function checkPermission(
  role: string,
  module: ModuleKey,
  action: ActionKey,
  collegeId?: string | null
): Promise<boolean> {
  if (FULL_GOVERNANCE_ROLES.has(role)) {
    return true;
  }

  try {
    const key = `${module}.${action}`;

    // 1. Check college-scoped overrides first
    if (collegeId) {
      const collegeOverrides = await getCollegeRoleOverrides(collegeId);
      const roleMap = collegeOverrides[role];
      if (roleMap && typeof roleMap[key] === "boolean") {
        return roleMap[key];
      }
    }

    // 2. Check global DB RolePermission table
    const rp = await prisma.rolePermission.findFirst({
      where: {
        role,
        permission: { module, action },
      },
    });

    if (rp !== null) {
      return rp.isGranted;
    }

    // 3. Fallback to institutional role defaults
    const defaults = buildDefaultMatrixForRole(role);
    return defaults[key] === true;
  } catch {
    return false;
  }
}

/**
 * Full `{ "MODULE.ACTION": boolean }` permission map for a user's role & college.
 */
export async function getPermissionsForRole(
  role: string,
  collegeId?: string | null
): Promise<Record<string, boolean>> {
  if (FULL_GOVERNANCE_ROLES.has(role)) {
    const all: Record<string, boolean> = {};
    for (const mod of Object.values(MODULES)) {
      for (const act of ALL_ACTION_KEYS) {
        all[`${mod}.${act}`] = true;
      }
    }
    return all;
  }

  try {
    const defaults = buildDefaultMatrixForRole(role);
    const rps = await prisma.rolePermission.findMany({
      where: { role },
      include: { permission: true },
    });

    const map: Record<string, boolean> = { ...defaults };

    for (const rp of rps) {
      map[`${rp.permission.module}.${rp.permission.action}`] = rp.isGranted;
    }

    if (collegeId) {
      const collegeOverrides = await getCollegeRoleOverrides(collegeId);
      const roleOverride = collegeOverrides[role];
      if (roleOverride && typeof roleOverride === "object") {
        for (const [k, v] of Object.entries(roleOverride)) {
          if (typeof v === "boolean") {
            map[k] = v;
          }
        }
      }
    }

    return map;
  } catch {
    return buildDefaultMatrixForRole(role);
  }
}
