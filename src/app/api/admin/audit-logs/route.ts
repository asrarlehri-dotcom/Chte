import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { requireApiModuleAccess, MODULES, ACTIONS } from "@/lib/api-permissions";

// GET /api/admin/audit-logs
export async function GET() {
  const access = await requireApiModuleAccess(MODULES.ADMIN_AUDIT_LOGS, ACTIONS.VIEW);
  if (!access.ok) {
    return NextResponse.json({ error: access.error || "Unauthorized" }, { status: access.status || 401 });
  }

  const isCentral = access.role === "SUPER_ADMIN" || access.role === "CHTE_ADMIN";

  const logs = await prisma.auditLog.findMany({
    where: !isCentral && access.collegeId ? { collegeId: access.collegeId } : undefined,
    orderBy: { createdAt: "desc" },
    take: 500, // limit to last 500 entries
  });

  return NextResponse.json(logs);
}
