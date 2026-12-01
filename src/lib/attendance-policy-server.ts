import { prisma } from "@/lib/prisma";
import {
  AttendancePolicyConfig,
  DEFAULT_ATTENDANCE_POLICY,
  normalizeAttendancePolicy,
} from "@/lib/attendance-policy";

export function policyKeyForCollege(collegeId?: string | null): string {
  return collegeId ? `${collegeId}:ATTENDANCE_POLICY` : "ATTENDANCE_POLICY";
}

export async function getCollegeAttendancePolicy(
  collegeId?: string | null
): Promise<AttendancePolicyConfig> {
  const keys = collegeId ? [policyKeyForCollege(collegeId), "ATTENDANCE_POLICY"] : ["ATTENDANCE_POLICY"];
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: keys }, isActive: true },
  });

  const collegeRow = collegeId ? rows.find((r) => r.key === policyKeyForCollege(collegeId)) : undefined;
  const globalRow = rows.find((r) => r.key === "ATTENDANCE_POLICY");
  const picked = collegeRow || globalRow;

  return picked ? normalizeAttendancePolicy(picked.value) : { ...DEFAULT_ATTENDANCE_POLICY };
}

export async function saveCollegeAttendancePolicy(
  collegeId: string | null | undefined,
  rawPolicy: unknown
): Promise<AttendancePolicyConfig> {
  const normalized = normalizeAttendancePolicy(rawPolicy);
  const key = policyKeyForCollege(collegeId);
  const serialized = JSON.stringify(normalized);

  await prisma.systemSetting.upsert({
    where: { key },
    update: {
      value: serialized,
      collegeId: collegeId || null,
      isActive: true,
    },
    create: {
      key,
      value: serialized,
      collegeId: collegeId || null,
      isActive: true,
    },
  });

  return normalized;
}
