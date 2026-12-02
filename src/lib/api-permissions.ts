import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  MODULES,
  ACTIONS,
  ModuleKey,
  ActionKey,
  checkPermission,
} from "@/lib/permissions";

export { MODULES, ACTIONS };

export async function requireApiModuleAccess(
  module: ModuleKey,
  action: ActionKey
): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  role: string;
  collegeId: string | null;
  userId?: string;
  email?: string | null;
  name?: string | null;
}> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized",
      role: "GUEST",
      collegeId: null,
    };
  }
  const u = session.user as {
    id?: string;
    role?: string;
    collegeId?: string | null;
    email?: string | null;
    name?: string | null;
  };
  const role = u.role || "GUEST";
  const collegeId = u.collegeId || null;

  const granted = await checkPermission(role, module, action, collegeId);
  if (!granted) {
    return {
      ok: false,
      status: 403,
      error: `Forbidden: Role "${role}" lacks ${module}.${action} permission.`,
      role,
      collegeId,
    };
  }

  return {
    ok: true,
    role,
    collegeId,
    userId: u.id,
    email: u.email,
    name: u.name,
  };
}
