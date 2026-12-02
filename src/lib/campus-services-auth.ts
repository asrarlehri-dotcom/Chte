import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ACTIONS, ActionKey, ModuleKey, checkPermission } from "@/lib/permissions";

export interface CampusServiceUser {
  id?: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  collegeId?: string | null;
  facultyId?: string | null;
}

const CENTRAL_ROLES = new Set(["CHTE_ADMIN", "SUPER_ADMIN"]);
const MANAGER_ROLES = new Set([
  "CHTE_ADMIN",
  "SUPER_ADMIN",
  "COLLEGE_ADMIN",
  "ADMIN",
  "PRINCIPAL",
  "BS_CONTROLLER",
]);

export async function resolveCampusServiceAccess(
  requestUrl: string | null,
  module: ModuleKey,
  action: ActionKey = ACTIONS.VIEW
): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  user?: CampusServiceUser;
  collegeId: string | null;
  isCentral: boolean;
  canManage: boolean;
}> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false, status: 401, error: "Unauthorized", collegeId: null, isCentral: false, canManage: false };
  }

  const user = session.user as CampusServiceUser;
  const role = user.role || "GUEST";
  const isCentral = CENTRAL_ROLES.has(role);
  const canManage = MANAGER_ROLES.has(role) || (await checkPermission(role, module, ACTIONS.EDIT));
  const allowed =
    MANAGER_ROLES.has(role) ||
    (action === ACTIONS.VIEW && (role === "FACULTY" || role === "BS_FACULTY" || role === "INTER_FACULTY")) ||
    (await checkPermission(role, module, action));

  if (!allowed) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: You do not have permission for this module action.",
      user,
      collegeId: user.collegeId || null,
      isCentral,
      canManage: false,
    };
  }

  let requestedCollegeId: string | null = null;
  if (requestUrl) {
    const { searchParams } = new URL(requestUrl);
    requestedCollegeId = searchParams.get("collegeId");
  }

  let collegeId =
    isCentral && requestedCollegeId
      ? requestedCollegeId
      : user.collegeId || requestedCollegeId || null;

  if (!collegeId) {
    const firstCollege = await prisma.college.findFirst({
      where: { isActive: true },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    collegeId = firstCollege?.id || null;
  }

  return { ok: true, user, collegeId, isCentral, canManage };
}

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function generateNextFeeChallanNumber(tx: PrismaTx): Promise<string> {
  const seqSetting = await tx.systemSetting.findUnique({
    where: { key: "CHALLAN_SEQUENCE_CURRENT" },
  });
  const currentSeq = Number(seqSetting?.value || "135622565");
  const nextSeq = Number.isNaN(currentSeq) ? 135622566 : currentSeq + 1;

  if (seqSetting) {
    await tx.systemSetting.update({
      where: { key: "CHALLAN_SEQUENCE_CURRENT" },
      data: { value: String(nextSeq) },
    });
  } else {
    await tx.systemSetting.create({
      data: { key: "CHALLAN_SEQUENCE_CURRENT", value: String(nextSeq) },
    });
  }

  return `FEE-${currentSeq}`;
}
