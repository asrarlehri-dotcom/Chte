import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MODULES,
  ROLES,
  getPermissionsForRole,
  getCollegeRoleOverrides,
  collegePermsSettingKey,
  collegeCustomRolesSettingKey,
} from "@/lib/permissions";
import {
  BUILT_IN_ROLES,
  MODULE_METADATA_LIST,
  ALL_ACTION_KEYS,
  RoleDefinition,
  buildDefaultMatrixForRole,
} from "@/lib/role-matrix";

const GOVERNANCE_ROLES = new Set<string>([
  ROLES.SUPER_ADMIN,
  ROLES.CHTE_ADMIN,
  ROLES.COLLEGE_ADMIN,
]);

const CENTRAL_ROLES = new Set<string>([ROLES.SUPER_ADMIN, ROLES.CHTE_ADMIN]);
const PROTECTED_ROLES = new Set<string>([
  ROLES.SUPER_ADMIN,
  ROLES.CHTE_ADMIN,
  ROLES.COLLEGE_ADMIN,
]);

async function resolveGovernanceContext(requestCollegeId?: string | null) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }

  const u = session.user as {
    id?: string;
    name?: string | null;
    email?: string | null;
    role?: string;
    collegeId?: string | null;
  };
  const role = u.role || "GUEST";
  if (!GOVERNANCE_ROLES.has(role)) {
    return {
      ok: false as const,
      status: 403,
      error: "Forbidden: Role & Permission Matrix requires College Admin or Central Admin access.",
    };
  }

  const isCentral = CENTRAL_ROLES.has(role);
  let targetCollegeId: string | null = null;

  if (isCentral) {
    targetCollegeId = requestCollegeId || null;
  } else {
    if (!u.collegeId) {
      const firstCollege = await prisma.college.findFirst({
        where: { isActive: true },
        select: { id: true },
      });
      targetCollegeId = firstCollege?.id || null;
    } else {
      if (requestCollegeId && requestCollegeId !== u.collegeId) {
        return {
          ok: false as const,
          status: 403,
          error: "Forbidden: You can only manage roles and permissions for your own college.",
        };
      }
      targetCollegeId = u.collegeId;
    }
  }

  return {
    ok: true as const,
    role,
    isCentral,
    targetCollegeId,
    userId: u.id,
    userEmail: u.email,
    userName: u.name,
  };
}

async function ensureAllPermissionsSeeded() {
  const existing = await prisma.permission.findMany();
  const existingSet = new Set(existing.map((p) => `${p.module}.${p.action}`));
  const missing: { module: string; action: string; description: string }[] = [];

  for (const modMeta of MODULE_METADATA_LIST) {
    for (const action of ALL_ACTION_KEYS) {
      const key = `${modMeta.key}.${action}`;
      if (!existingSet.has(key)) {
        missing.push({
          module: modMeta.key,
          action,
          description: `${action} access for ${modMeta.title}`,
        });
      }
    }
  }

  if (missing.length > 0) {
    await prisma.permission.createMany({
      data: missing,
      skipDuplicates: true,
    });
  }

  return prisma.permission.findMany({
    orderBy: [{ module: "asc" }, { action: "asc" }],
  });
}

async function loadCustomRolesForKey(key: string): Promise<RoleDefinition[]> {
  try {
    const rec = await prisma.systemSetting.findUnique({ where: { key } });
    if (!rec?.value) return [];
    const parsed = JSON.parse(rec.value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r.key === "string" && typeof r.label === "string")
      .map((r) => ({
        key: String(r.key),
        label: String(r.label),
        badge: String(r.badge || "Custom Role"),
        category: "CUSTOM" as const,
        description: String(r.description || "Custom role defined by College Admin."),
        isCustom: true,
        isSystemLocked: false,
        isCentralOnly: false,
      }));
  } catch {
    return [];
  }
}

async function saveCustomRolesForKey(
  key: string,
  roles: RoleDefinition[],
  collegeId?: string | null
) {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value: JSON.stringify(roles) },
    create: {
      key,
      value: JSON.stringify(roles),
      collegeId: collegeId || null,
    },
  });
}

// GET /api/admin/permissions?collegeId=...
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedCollegeId = searchParams.get("collegeId");
    const ctx = await resolveGovernanceContext(requestedCollegeId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    const permissions = await ensureAllPermissionsSeeded();

    // Load custom roles (global + target college if scoped)
    const globalCustomRoles = await loadCustomRolesForKey(collegeCustomRolesSettingKey(null));
    const collegeCustomRoles = ctx.targetCollegeId
      ? await loadCustomRolesForKey(collegeCustomRolesSettingKey(ctx.targetCollegeId))
      : [];

    const mergedCustomMap = new Map<string, RoleDefinition>();
    for (const r of globalCustomRoles) mergedCustomMap.set(r.key, r);
    for (const r of collegeCustomRoles) mergedCustomMap.set(r.key, r);
    const customRoles = Array.from(mergedCustomMap.values());

    const visibleBuiltIn = BUILT_IN_ROLES.filter((r) => ctx.isCentral || !r.isCentralOnly);
    const rolesCatalog: RoleDefinition[] = [...visibleBuiltIn, ...customRoles];

    // Effective permission map for every visible role
    const effectiveMatrixByRole: Record<string, Record<string, boolean>> = {};
    await Promise.all(
      rolesCatalog.map(async (r) => {
        effectiveMatrixByRole[r.key] = await getPermissionsForRole(r.key, ctx.targetCollegeId);
      })
    );

    const collegeOverrides = ctx.targetCollegeId
      ? await getCollegeRoleOverrides(ctx.targetCollegeId)
      : {};

    // Legacy shape compatibility (`rolePerms`) mapped cleanly via Permission.id
    const permIdByKey = new Map<string, string>();
    for (const p of permissions) {
      permIdByKey.set(`${p.module}.${p.action}`, p.id);
    }
    const rolePerms: Record<string, Record<string, boolean>> = {};
    for (const r of rolesCatalog) {
      const m: Record<string, boolean> = {};
      const eff = effectiveMatrixByRole[r.key] || {};
      for (const [k, v] of Object.entries(eff)) {
        const pid = permIdByKey.get(k);
        if (pid) m[pid] = v;
      }
      rolePerms[r.key] = m;
    }

    let collegeInfo: { id: string; name: string; code: string } | null = null;
    if (ctx.targetCollegeId) {
      collegeInfo = await prisma.college.findUnique({
        where: { id: ctx.targetCollegeId },
        select: { id: true, name: true, code: true },
      });
    }

    return NextResponse.json({
      isCentral: ctx.isCentral,
      targetCollegeId: ctx.targetCollegeId,
      collegeInfo,
      permissions,
      rolesCatalog,
      customRoles,
      effectiveMatrixByRole,
      collegeOverrides,
      rolePerms,
    });
  } catch (error) {
    console.error("GET /api/admin/permissions error:", error);
    return NextResponse.json({ error: "Failed to load role permissions matrix" }, { status: 500 });
  }
}

// POST /api/admin/permissions — save role permission matrix or reset/grant/revoke
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      role?: string;
      collegeId?: string | null;
      updates?: Record<string, boolean>;
      mode?: "SAVE" | "RESET_PRESET" | "GRANT_ALL" | "REVOKE_ALL";
    };

    const ctx = await resolveGovernanceContext(body.collegeId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    const targetRole = String(body.role || "").trim();
    if (!targetRole) {
      return NextResponse.json({ error: "Target role is required" }, { status: 400 });
    }

    if (PROTECTED_ROLES.has(targetRole)) {
      return NextResponse.json(
        { error: `Role "${targetRole}" is a locked governance role with permanent full access.` },
        { status: 403 }
      );
    }

    const mode = body.mode || "SAVE";
    const allPermissions = await ensureAllPermissionsSeeded();
    const permById = new Map(allPermissions.map((p) => [p.id, `${p.module}.${p.action}`]));

    // Normalize updates whether passed as "MODULE.ACTION" keys or permission UUIDs
    const normalizedUpdates: Record<string, boolean> = {};
    if (body.updates && typeof body.updates === "object") {
      for (const [k, v] of Object.entries(body.updates)) {
        if (typeof v !== "boolean") continue;
        const resolvedKey = permById.get(k) || k;
        normalizedUpdates[resolvedKey] = v;
      }
    }

    if (ctx.targetCollegeId) {
      // College-scoped override saved in SystemSetting (isolated per campus)
      const settingKey = collegePermsSettingKey(ctx.targetCollegeId);
      const currentOverrides = await getCollegeRoleOverrides(ctx.targetCollegeId);

      if (mode === "RESET_PRESET") {
        delete currentOverrides[targetRole];
      } else if (mode === "GRANT_ALL" || mode === "REVOKE_ALL") {
        const val = mode === "GRANT_ALL";
        const fullMap: Record<string, boolean> = {};
        for (const mod of Object.values(MODULES)) {
          for (const act of ALL_ACTION_KEYS) {
            fullMap[`${mod}.${act}`] = val;
          }
        }
        currentOverrides[targetRole] = fullMap;
      } else {
        const existingRoleMap = currentOverrides[targetRole] || {};
        currentOverrides[targetRole] = {
          ...existingRoleMap,
          ...normalizedUpdates,
        };
      }

      await prisma.systemSetting.upsert({
        where: { key: settingKey },
        update: { value: JSON.stringify(currentOverrides) },
        create: {
          key: settingKey,
          value: JSON.stringify(currentOverrides),
          collegeId: ctx.targetCollegeId,
        },
      });
    } else {
      // Central HEMIS global defaults saved in RolePermission table
      if (mode === "RESET_PRESET") {
        await prisma.rolePermission.deleteMany({ where: { role: targetRole } });
      } else if (mode === "GRANT_ALL" || mode === "REVOKE_ALL") {
        const val = mode === "GRANT_ALL";
        for (const p of allPermissions) {
          await prisma.rolePermission.upsert({
            where: { role_permissionId: { role: targetRole, permissionId: p.id } },
            update: { isGranted: val },
            create: { role: targetRole, permissionId: p.id, isGranted: val },
          });
        }
      } else {
        const permIdMap = new Map(allPermissions.map((p) => [`${p.module}.${p.action}`, p.id]));
        for (const [key, isGranted] of Object.entries(normalizedUpdates)) {
          const permissionId = permIdMap.get(key);
          if (!permissionId) continue;
          await prisma.rolePermission.upsert({
            where: { role_permissionId: { role: targetRole, permissionId } },
            update: { isGranted },
            create: { role: targetRole, permissionId, isGranted },
          });
        }
      }
    }

    await prisma.auditLog.create({
      data: {
        userId: ctx.userId,
        userEmail: ctx.userEmail || undefined,
        userName: ctx.userName || undefined,
        action: "UPDATE",
        entity: "RolePermission",
        entityId: targetRole,
        collegeId: ctx.targetCollegeId || null,
        description: `Updated permission matrix for role "${targetRole}" (mode=${mode})`,
      },
    });

    const matrix = await getPermissionsForRole(targetRole, ctx.targetCollegeId);
    return NextResponse.json({ success: true, role: targetRole, matrix });
  } catch (error) {
    console.error("POST /api/admin/permissions error:", error);
    return NextResponse.json({ error: "Failed to save permissions matrix" }, { status: 500 });
  }
}

// PUT /api/admin/permissions — create or update a Custom Role
export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      key?: string;
      label?: string;
      badge?: string;
      description?: string;
      cloneFromRole?: string;
      isEdit?: boolean;
      collegeId?: string | null;
    };

    const ctx = await resolveGovernanceContext(body.collegeId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    const label = String(body.label || "").trim();
    if (label.length < 2) {
      return NextResponse.json({ error: "Role display name must be at least 2 characters." }, { status: 400 });
    }

    const rawKey = String(body.key || label)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");

    if (rawKey.length < 2 || rawKey.length > 40) {
      return NextResponse.json(
        { error: "Role key must be between 2 and 40 alphanumeric/underscore characters." },
        { status: 400 }
      );
    }

    const builtInKeys = new Set<string>([
      ...BUILT_IN_ROLES.map((r) => r.key),
      ROLES.STUDENT,
      "TEACHER",
      "GUEST",
    ]);
    if (builtInKeys.has(rawKey)) {
      return NextResponse.json(
        { error: `Role key "${rawKey}" is reserved for a built-in system role.` },
        { status: 400 }
      );
    }

    const settingKey = collegeCustomRolesSettingKey(ctx.targetCollegeId);
    const existingList = await loadCustomRolesForKey(settingKey);
    const existingIdx = existingList.findIndex((r) => r.key === rawKey);

    if (!body.isEdit && existingIdx !== -1) {
      return NextResponse.json(
        { error: `Custom role "${rawKey}" already exists.` },
        { status: 409 }
      );
    }

    const newRoleDef: RoleDefinition = {
      key: rawKey,
      label,
      badge: String(body.badge || "Custom Role").trim() || "Custom Role",
      category: "CUSTOM",
      description:
        String(body.description || "").trim() ||
        "Custom institutional role managed by College Admin.",
      isCustom: true,
      isSystemLocked: false,
      isCentralOnly: false,
    };

    const nextList =
      existingIdx !== -1
        ? existingList.map((r, i) => (i === existingIdx ? newRoleDef : r))
        : [...existingList, newRoleDef];

    await saveCustomRolesForKey(settingKey, nextList, ctx.targetCollegeId);

    // Seed initial permissions from cloneFromRole if creating
    if (!body.isEdit) {
      const clonedMatrix = body.cloneFromRole
        ? await getPermissionsForRole(body.cloneFromRole, ctx.targetCollegeId)
        : buildDefaultMatrixForRole(rawKey);

      if (ctx.targetCollegeId) {
        const permKey = collegePermsSettingKey(ctx.targetCollegeId);
        const currentOverrides = await getCollegeRoleOverrides(ctx.targetCollegeId);
        currentOverrides[rawKey] = clonedMatrix;
        await prisma.systemSetting.upsert({
          where: { key: permKey },
          update: { value: JSON.stringify(currentOverrides) },
          create: {
            key: permKey,
            value: JSON.stringify(currentOverrides),
            collegeId: ctx.targetCollegeId,
          },
        });
      } else {
        const allPermissions = await ensureAllPermissionsSeeded();
        for (const p of allPermissions) {
          const k = `${p.module}.${p.action}`;
          await prisma.rolePermission.upsert({
            where: { role_permissionId: { role: rawKey, permissionId: p.id } },
            update: { isGranted: clonedMatrix[k] === true },
            create: { role: rawKey, permissionId: p.id, isGranted: clonedMatrix[k] === true },
          });
        }
      }
    }

    await prisma.auditLog.create({
      data: {
        userId: ctx.userId,
        userEmail: ctx.userEmail || undefined,
        userName: ctx.userName || undefined,
        action: body.isEdit ? "UPDATE" : "CREATE",
        entity: "CustomRole",
        entityId: rawKey,
        collegeId: ctx.targetCollegeId || null,
        description: `${body.isEdit ? "Updated" : "Created"} custom role "${label}" (${rawKey})`,
      },
    });

    return NextResponse.json({ success: true, role: newRoleDef });
  } catch (error) {
    console.error("PUT /api/admin/permissions error:", error);
    return NextResponse.json({ error: "Failed to save custom role" }, { status: 500 });
  }
}

// DELETE /api/admin/permissions?roleKey=...&collegeId=...
export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const roleKey = String(searchParams.get("roleKey") || body.roleKey || "").trim();
    const requestedCollegeId =
      searchParams.get("collegeId") ||
      (typeof body.collegeId === "string" ? body.collegeId : null);

    const ctx = await resolveGovernanceContext(requestedCollegeId);
    if (!ctx.ok) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!roleKey) {
      return NextResponse.json({ error: "roleKey is required" }, { status: 400 });
    }

    const builtInKeys = new Set<string>([
      ...BUILT_IN_ROLES.map((r) => r.key),
      ROLES.STUDENT,
      "TEACHER",
      "GUEST",
    ]);
    if (builtInKeys.has(roleKey)) {
      return NextResponse.json(
        { error: "Built-in institutional roles cannot be deleted." },
        { status: 400 }
      );
    }

    // Check if any users in scope currently have this custom role
    const assignedCount = await prisma.user.count({
      where: {
        role: roleKey,
        ...(ctx.targetCollegeId ? { collegeId: ctx.targetCollegeId } : {}),
      },
    });

    if (assignedCount > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete role "${roleKey}" because ${assignedCount} user account(s) are currently assigned to it. Reassign those users first.`,
        },
        { status: 409 }
      );
    }

    const customKey = collegeCustomRolesSettingKey(ctx.targetCollegeId);
    const existingList = await loadCustomRolesForKey(customKey);
    const filtered = existingList.filter((r) => r.key !== roleKey);
    await saveCustomRolesForKey(customKey, filtered, ctx.targetCollegeId);

    if (ctx.targetCollegeId) {
      const permKey = collegePermsSettingKey(ctx.targetCollegeId);
      const currentOverrides = await getCollegeRoleOverrides(ctx.targetCollegeId);
      if (currentOverrides[roleKey]) {
        delete currentOverrides[roleKey];
        await prisma.systemSetting.upsert({
          where: { key: permKey },
          update: { value: JSON.stringify(currentOverrides) },
          create: {
            key: permKey,
            value: JSON.stringify(currentOverrides),
            collegeId: ctx.targetCollegeId,
          },
        });
      }
    } else {
      await prisma.rolePermission.deleteMany({ where: { role: roleKey } });
    }

    await prisma.auditLog.create({
      data: {
        userId: ctx.userId,
        userEmail: ctx.userEmail || undefined,
        userName: ctx.userName || undefined,
        action: "DELETE",
        entity: "CustomRole",
        entityId: roleKey,
        collegeId: ctx.targetCollegeId || null,
        description: `Deleted custom role "${roleKey}"`,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/admin/permissions error:", error);
    return NextResponse.json({ error: "Failed to delete custom role" }, { status: 500 });
  }
}
