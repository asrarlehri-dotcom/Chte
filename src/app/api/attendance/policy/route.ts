import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getCollegeAttendancePolicy,
  saveCollegeAttendancePolicy,
} from "@/lib/attendance-policy-server";
import { checkPermission, MODULES, ACTIONS } from "@/lib/permissions";

interface SessionUserMeta {
  id?: string;
  name?: string | null;
  role?: string;
  collegeId?: string | null;
}

async function resolveCollegeId(user: SessionUserMeta | undefined, requestedCollegeId?: string | null) {
  if (requestedCollegeId) return requestedCollegeId;
  if (user?.collegeId) return user.collegeId;
  const first = await prisma.college.findFirst({ where: { isActive: true }, select: { id: true } });
  return first?.id || null;
}

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const { searchParams } = new URL(request.url);
    const collegeId = await resolveCollegeId(user, searchParams.get("collegeId"));
    const policy = await getCollegeAttendancePolicy(collegeId);
    return NextResponse.json({ policy, collegeId });
  } catch (error) {
    console.error("GET /api/attendance/policy error:", error);
    return NextResponse.json({ error: "Failed to load attendance policy" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as SessionUserMeta | undefined;
    if (!session || !user?.role) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const canConfigure =
      (await checkPermission(user.role, MODULES.BS_ATTENDANCE, ACTIONS.APPROVE, user.collegeId ?? null)) ||
      (await checkPermission(user.role, MODULES.BS_ATTENDANCE, ACTIONS.EDIT, user.collegeId ?? null)) ||
      (await checkPermission(user.role, MODULES.ADMIN_SETTINGS, ACTIONS.EDIT, user.collegeId ?? null));
    if (!canConfigure) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const collegeId = await resolveCollegeId(
      user,
      typeof body.collegeId === "string" ? body.collegeId : null
    );
    const policy = await saveCollegeAttendancePolicy(collegeId, body.policy ?? body);

    return NextResponse.json({ success: true, policy, collegeId });
  } catch (error) {
    console.error("POST /api/attendance/policy error:", error);
    return NextResponse.json({ error: "Failed to save attendance policy" }, { status: 500 });
  }
}
