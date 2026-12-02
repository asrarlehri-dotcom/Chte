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

async function getAllValidRoleKeys(collegeId?: string | null): Promise<Set<string>> {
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

// GET /api/admin/users
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const u = session.user as { role?: string; collegeId?: string | null };
    const sessionRole = u.role || "";
    const sessionCollegeId = u.collegeId || null;

    if (!ALLOWED_USER_MANAGERS.has(sessionRole)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isCentral = CENTRAL_ONLY_ROLES.has(sessionRole);
    const { searchParams } = new URL(req.url);
    const requestedCollegeId = searchParams.get("collegeId");

    let collegeFilter: string | undefined = undefined;
    if (!isCentral) {
      if (!sessionCollegeId) {
        return NextResponse.json({ error: "College Admin account is not linked to a college." }, { status: 403 });
      }
      collegeFilter = sessionCollegeId;
    } else if (requestedCollegeId) {
      collegeFilter = requestedCollegeId;
    }

    const users = await prisma.user.findMany({
      where: {
        ...(collegeFilter ? { collegeId: collegeFilter } : {}),
        // College admins should never view central super admin accounts
        ...(!isCentral ? { role: { notIn: ["CHTE_ADMIN", "SUPER_ADMIN"] } } : {}),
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
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(users);
  } catch (error) {
    console.error("GET /api/admin/users error:", error);
    return NextResponse.json({ error: "Failed to fetch users" }, { status: 500 });
  }
}

// POST /api/admin/users — create staff/portal user & assign built-in or custom role
export async function POST(req: NextRequest) {
  try {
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
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      password?: string;
      role?: string;
      collegeId?: string | null;
      isActive?: boolean;
    };

    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const assignedRole = String(body.role || "").trim();

    if (!name || !email || !password || !assignedRole) {
      return NextResponse.json(
        { error: "Name, email, password, and role are required." },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    if (!isCentral && CENTRAL_ONLY_ROLES.has(assignedRole)) {
      return NextResponse.json(
        { error: "College Admin cannot create Central HEMIS or Super Admin accounts." },
        { status: 403 }
      );
    }

    let targetCollegeId: string | null = null;
    if (!isCentral) {
      if (!actor.collegeId) {
        return NextResponse.json(
          { error: "College Admin session is not linked to a college." },
          { status: 403 }
        );
      }
      targetCollegeId = actor.collegeId;
    } else {
      targetCollegeId = body.collegeId || actor.collegeId || null;
    }

    const validRoles = await getAllValidRoleKeys(targetCollegeId);
    if (!validRoles.has(assignedRole)) {
      return NextResponse.json(
        { error: `Unknown role "${assignedRole}". Create it first in Role Permissions if custom.` },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role: assignedRole,
        collegeId: targetCollegeId,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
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
        action: "CREATE",
        entity: "User",
        entityId: created.id,
        collegeId: targetCollegeId,
        description: `Created user "${created.email}" with role "${assignedRole}"`,
      },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/users error:", error);
    return NextResponse.json({ error: "Failed to create user account" }, { status: 500 });
  }
}
