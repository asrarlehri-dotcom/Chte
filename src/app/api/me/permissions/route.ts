import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getPermissionsForRole } from "@/lib/permissions";

// GET /api/me/permissions — returns permission map for current user's role
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { role?: string; collegeId?: string | null } | undefined;
    const role = user?.role ?? "GUEST";
    const permissions = await getPermissionsForRole(role, user?.collegeId ?? null);
    return NextResponse.json({ role, permissions });
  } catch {
    return NextResponse.json({ role: "GUEST", permissions: {} });
  }
}
