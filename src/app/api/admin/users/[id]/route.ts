import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { ROLES, collegeCustomRolesSettingKey } from "@/lib/permissions";
import { BUILT_IN_ROLES, RoleDefinition } from "@/lib/role-matrix";

const ALLOWED_USER_MANAGERS = new Set<string>([
  ROLES.SUPER_ADMIN,
  ROLES.CHTE_ADMIN,
  ROLES.COLLEGE_ADMIN,
]);

const CENTRAL_ONLY_ROLES = new Set<string>([ROLES.SUPER_ADMIN, ROLES.CHTE_ADMIN]);

async function getValidRolesForScope(collegeId?: string | null): Promise<Set<string>> {
  const keys = new Set<string>([
    ...BUILT_IN_ROLES.map((r) => r.key),
    ROLES.STUDENT,
    "TEACHER",
  ]);
  const settingKeys = [collegeCustomRolesSettingKey(null)];
  if (collegeId) settingKeys.push(collegeCustomRolesSettingKey(collegeId));

  const recs = await prisma.systemSetting.findMany({
    where: { key: { in: settingKeys } },
  });
  for (const rec of recs) {
    try {
      const parsed = JSON.parse(rec.value) as RoleDefinition[];
      if (Array.isArray(parsed)) {
        for (const r of parsed) {
          if (r?.key) keys.add(String(r.key));
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return keys;
}

// PATCH /api/admin/users/[id] — update role, active status, name, or password
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const actor = session.user as {
      id?: string;
      email?: string | null;
      name?: string | null;
      role?: string;
      collegeId?: string | null;
    };
    const actorRole = actor.role || "";
    if (!ALLOWED_USER_MANAGERS.has(actorRole)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isCentral = CENTRAL_ONLY_ROLES.has(actorRole);

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // College scoping & apex protection
    if (!isCentral) {
      if (CENTRAL_ONLY_ROLES.has(existingUser.role)) {
        return NextResponse.json(
          { error: "Forbidden: College Admin cannot modify Central HEMIS accounts." },
          { status: 403 }
        );
      }
      if (!actor.collegeId || existingUser.collegeId !== actor.collegeId) {
        return NextResponse.json(
          { error: "Forbidden: You can only manage users within your own college." },
          { status: 403 }
        );
      }
    }

    const body = (await req.json()) as {
      role?: string;
      isActive?: boolean;
      name?: string;
      newPassword?: string;
    };

    if (actor.id === id) {
      if (body.isActive === false) {
        return NextResponse.json(
          { error: "Cannot deactivate your own active governance session." },
          { status: 400 }
        );
      }
      if (body.role && body.role !== existingUser.role && !isCentral) {
        return NextResponse.json(
          { error: "Cannot downgrade your own College Admin role." },
          { status: 400 }
        );
      }
    }

    if (body.role !== undefined) {
      const nextRole = String(body.role).trim();
      if (!isCentral && CENTRAL_ONLY_ROLES.has(nextRole)) {
        return NextResponse.json(
          { error: "Forbidden: College Admin cannot assign Central Admin roles." },
          { status: 403 }
        );
      }
      const validRoles = await getValidRolesForScope(existingUser.collegeId || actor.collegeId);
      if (!validRoles.has(nextRole)) {
        return NextResponse.json(
          { error: `Invalid or unknown role "${nextRole}".` },
          { status: 400 }
        );
      }
    }

    let passwordHash: string | undefined = undefined;
    if (body.newPassword && String(body.newPassword).trim().length > 0) {
      const pwd = String(body.newPassword);
      if (pwd.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters long." },
          { status: 400 }
        );
      }
      passwordHash = await bcrypt.hash(pwd, 10);
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(body.role !== undefined ? { role: String(body.role).trim() } : {}),
        ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
        ...(body.name !== undefined && String(body.name).trim()
          ? { name: String(body.name).trim() }
          : {}),
        ...(passwordHash ? { password: passwordHash } : {}),
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        collegeId: true,
        createdAt: true,
        college: { select: { id: true, name: true, code: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: actor.id,
        userEmail: actor.email || undefined,
        userName: actor.name || undefined,
        action: "UPDATE",
        entity: "User",
        entityId: id,
        collegeId: existingUser.collegeId || null,
        description: `Updated user "${updated.email}" (role=${updated.role}, active=${updated.isActive})`,
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PATCH /api/admin/users/[id] error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

// DELETE /api/admin/users/[id] — soft deactivate user
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const actor = session.user as {
      id?: string;
      email?: string | null;
      name?: string | null;
      role?: string;
      collegeId?: string | null;
    };
    const actorRole = actor.role || "";
    if (!ALLOWED_USER_MANAGERS.has(actorRole)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isCentral = CENTRAL_ONLY_ROLES.has(actorRole);
    if (actor.id === id) {
      return NextResponse.json({ error: "Cannot delete your own account." }, { status: 400 });
    }

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (!isCentral) {
      if (CENTRAL_ONLY_ROLES.has(existingUser.role)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (!actor.collegeId || existingUser.collegeId !== actor.collegeId) {
        return NextResponse.json(
          { error: "Forbidden: You can only manage users within your own college." },
          { status: 403 }
        );
      }
    }

    await prisma.user.update({
      where: { id },
      data: { isActive: false },
    });

    await prisma.auditLog.create({
      data: {
        userId: actor.id,
        userEmail: actor.email || undefined,
        userName: actor.name || undefined,
        action: "DEACTIVATE",
        entity: "User",
        entityId: id,
        collegeId: existingUser.collegeId || null,
        description: `Deactivated user "${existingUser.email}"`,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/admin/users/[id] error:", error);
    return NextResponse.json({ error: "Failed to deactivate user" }, { status: 500 });
  }
}
