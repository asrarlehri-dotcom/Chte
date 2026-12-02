import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSyncedStaffDirectory } from "@/lib/attendance-sync";
import { getCollegeAttendancePolicy } from "@/lib/attendance-policy-server";
import { getFacultyForSessionUser, isFacultyOnlyRole } from "@/lib/attendance-class-auth";
import {
  AttendanceStatus,
  VerificationMethod,
  canAcceptAttendanceMethod,
} from "@/lib/attendance-policy";

interface SessionUserMeta {
  id?: string;
  name?: string | null;
  email?: string | null;
  role?: string;
  facultyId?: string | null;
  collegeId?: string | null;
}

function formatCurrentTimeLabel(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const isCentral = user.role === "CHTE_ADMIN" || user.role === "SUPER_ADMIN";
    const { searchParams } = new URL(request.url);

    const dateStr = searchParams.get("date") || new Date().toISOString().split("T")[0];
    const categoryFilter = searchParams.get("category") || "ALL"; // ALL | TEACHING | NON_TEACHING
    const departmentIdFilter = searchParams.get("departmentId") || "ALL";
    const mode = searchParams.get("mode") || "daily";
    const collegeId =
      searchParams.get("collegeId") || (!isCentral ? user.collegeId || null : null);

    const [allStaff, policy] = await Promise.all([
      getSyncedStaffDirectory(collegeId, dateStr),
      getCollegeAttendancePolicy(collegeId),
    ]);

    const filteredStaff = allStaff.filter((s) => {
      if (categoryFilter !== "ALL" && s.staffCategory !== categoryFilter) return false;
      if (departmentIdFilter !== "ALL" && s.departmentId !== departmentIdFilter) return false;
      return true;
    });

    const facultyIds = filteredStaff.map((s) => s.facultyId);

    if (mode === "analytics") {
      const fromStr = searchParams.get("from") || `${dateStr.slice(0, 7)}-01`;
      const toStr = searchParams.get("to") || dateStr;
      const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
      const toDate = new Date(`${toStr}T23:59:59.999Z`);

      const rangeRows =
        facultyIds.length > 0
          ? await prisma.staffAttendance.findMany({
              where: {
                isActive: true,
                facultyId: { in: facultyIds },
                date: { gte: fromDate, lte: toDate },
              },
            })
          : [];

      const byStaff = new Map<string, typeof rangeRows>();
      for (const row of rangeRows) {
        const list = byStaff.get(row.facultyId) || [];
        list.push(row);
        byStaff.set(row.facultyId, list);
      }

      const analytics = filteredStaff.map((s) => {
        const rows = byStaff.get(s.facultyId) || [];
        const presentCount = rows.filter((r) => r.status === "PRESENT").length;
        const absentCount = rows.filter((r) => r.status === "ABSENT").length;
        const leaveCount = rows.filter((r) => r.status === "LEAVE").length;
        const totalDays = rows.length;
        const percentage = totalDays > 0 ? Number(((presentCount / totalDays) * 100).toFixed(1)) : 100;

        return {
          facultyId: s.facultyId,
          name: s.name,
          designation: s.designation,
          departmentName: s.departmentName,
          staffCategory: s.staffCategory,
          bpsScale: s.bpsScale,
          totalDays,
          presentCount,
          absentCount,
          leaveCount,
          percentage,
          manualCount: rows.filter((r) => r.verificationMethod === "MANUAL").length,
          fingerprintCount: rows.filter((r) => r.verificationMethod === "FINGERPRINT").length,
          faceCount: rows.filter((r) => r.verificationMethod === "FACE").length,
        };
      });

      return NextResponse.json({ analytics, policy, from: fromStr, to: toStr });
    }

    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);

    const [attRows, bioProfiles] = await Promise.all([
      facultyIds.length > 0
        ? prisma.staffAttendance.findMany({
            where: {
              isActive: true,
              facultyId: { in: facultyIds },
              date: { gte: startOfDay, lte: endOfDay },
            },
          })
        : Promise.resolve([]),
      facultyIds.length > 0
        ? prisma.biometricProfile.findMany({
            where: {
              isActive: true,
              subjectType: "STAFF",
              subjectId: { in: facultyIds },
            },
          })
        : Promise.resolve([]),
    ]);

    const attMap = new Map(attRows.map((a) => [a.facultyId, a]));
    const bioMap = new Map(bioProfiles.map((b) => [b.subjectId, b]));

    const records = filteredStaff.map((s) => {
      const att = attMap.get(s.facultyId);
      const bio = bioMap.get(s.facultyId);
      let faceDescriptor: number[] | null = null;
      if (bio?.faceDescriptorJson) {
        try {
          const parsed = JSON.parse(bio.faceDescriptorJson);
          if (Array.isArray(parsed)) faceDescriptor = parsed;
        } catch {}
      }

      const defaultStatus: AttendanceStatus = s.onOfficialLeave ? "LEAVE" : "PRESENT";

      return {
        facultyId: s.facultyId,
        name: s.name,
        email: s.email,
        fatherName: s.fatherName,
        designation: s.designation,
        departmentId: s.departmentId,
        departmentName: s.departmentName,
        staffCategory: s.staffCategory,
        bpsScale: s.bpsScale,
        officeSection: s.officeSection,
        personalNo: s.personalNo,
        cnic: s.cnic,
        profilePhoto: s.photo || bio?.facePhotoUrl || null,
        onOfficialLeave: s.onOfficialLeave,
        leaveSummary: s.leaveSummary,
        status: (att?.status as AttendanceStatus) || defaultStatus,
        isMarked: Boolean(att),
        verificationMethod: (att?.verificationMethod as VerificationMethod) || "MANUAL",
        checkInTime: att?.checkInTime || null,
        checkOutTime: att?.checkOutTime || null,
        remarks: att?.remarks || (s.onOfficialLeave && !att ? s.leaveSummary || "Sanctioned Leave" : ""),
        confidenceScore: att?.confidenceScore ?? null,
        hasFace: Boolean(faceDescriptor && faceDescriptor.length > 0),
        faceDescriptor,
        hasFingerprint: Boolean(bio?.webauthnCredentialId || bio?.fingerprintTemplateId),
        webauthnCredentialId: bio?.webauthnCredentialId || null,
        fingerprintTemplateId: bio?.fingerprintTemplateId || null,
      };
    });

    return NextResponse.json({
      records,
      policy,
      totals: {
        all: allStaff.length,
        teaching: allStaff.filter((s) => s.staffCategory === "TEACHING").length,
        nonTeaching: allStaff.filter((s) => s.staffCategory === "NON_TEACHING").length,
      },
    });
  } catch (error) {
    console.error("GET /api/staff-attendance error:", error);
    return NextResponse.json({ error: "Failed to load staff attendance" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const { checkPermission, MODULES, ACTIONS } = await import("@/lib/permissions");
    const canManageStaffAttendance =
      !isFacultyOnlyRole(user.role) &&
      user.role &&
      ((await checkPermission(user.role, MODULES.CAMPUS_FACULTY, ACTIONS.EDIT, user.collegeId ?? null)) ||
        (await checkPermission(user.role, MODULES.CAMPUS_FACULTY, ACTIONS.ADD, user.collegeId ?? null)) ||
        (await checkPermission(user.role, MODULES.BS_ATTENDANCE, ACTIONS.APPROVE, user.collegeId ?? null)));
    if (!canManageStaffAttendance) {
      return NextResponse.json(
        { error: "Staff attendance register requires Campus Faculty/Staff Attendance permission." },
        { status: 403 }
      );
    }
    const body = (await request.json()) as {
      date?: string;
      records?: Array<{
        facultyId: string;
        status: AttendanceStatus;
        verificationMethod?: VerificationMethod;
        checkInTime?: string | null;
        checkOutTime?: string | null;
        remarks?: string;
        confidenceScore?: number | null;
        staffCategory?: string;
      }>;
    };

    const dateStr = body.date;
    const records = body.records;
    if (!dateStr || !Array.isArray(records)) {
      return NextResponse.json({ error: "Missing date or staff attendance records" }, { status: 400 });
    }

    const collegeId = user.collegeId || null;
    const policy = await getCollegeAttendancePolicy(collegeId);

    for (const r of records) {
      const method: VerificationMethod = r.verificationMethod || "MANUAL";
      const status: AttendanceStatus = r.status || "PRESENT";
      const check = canAcceptAttendanceMethod(policy, "STAFF", method, status);
      if (!check.allowed) {
        return NextResponse.json({ error: check.reason }, { status: 403 });
      }
    }

    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
    const midDay = new Date(`${dateStr}T12:00:00.000Z`);
    const facultyIds = records.map((r) => r.facultyId);

    await prisma.$transaction(async (tx) => {
      if (facultyIds.length > 0) {
        await tx.staffAttendance.deleteMany({
          where: {
            facultyId: { in: facultyIds },
            date: { gte: startOfDay, lte: endOfDay },
          },
        });
      }

      if (records.length > 0) {
        await tx.staffAttendance.createMany({
          data: records.map((r) => ({
            facultyId: r.facultyId,
            date: midDay,
            status: r.status || "PRESENT",
            verificationMethod: r.verificationMethod || "MANUAL",
            checkInTime: r.checkInTime || (r.status === "PRESENT" ? formatCurrentTimeLabel() : null),
            checkOutTime: r.checkOutTime || null,
            remarks: r.remarks?.trim() || null,
            confidenceScore: typeof r.confidenceScore === "number" ? r.confidenceScore : null,
            staffCategory: r.staffCategory || null,
            markedBy: user.name || user.email || "Admin",
            collegeId,
          })),
        });
      }
    });

    return NextResponse.json({ success: true, count: records.length });
  } catch (error) {
    console.error("POST /api/staff-attendance error:", error);
    return NextResponse.json({ error: "Failed to save staff attendance" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const body = (await request.json()) as {
      facultyId: string;
      date?: string;
      method: VerificationMethod;
      status?: AttendanceStatus;
      confidenceScore?: number;
      staffCategory?: string;
      remarks?: string;
      action?: "CHECKIN" | "CHECKOUT";
    };

    if (isFacultyOnlyRole(user.role)) {
      const ownFac = await getFacultyForSessionUser(user);
      if (!ownFac || ownFac.id !== body.facultyId) {
        return NextResponse.json(
          { error: "Faculty accounts can only mark biometric check-in for their own profile." },
          { status: 403 }
        );
      }
    }

    if (!body.facultyId || !body.method) {
      return NextResponse.json({ error: "facultyId and verification method required" }, { status: 400 });
    }

    const collegeId = user.collegeId || null;
    const policy = await getCollegeAttendancePolicy(collegeId);
    const status: AttendanceStatus = body.status || "PRESENT";

    const policyCheck = canAcceptAttendanceMethod(policy, "STAFF", body.method, status);
    if (!policyCheck.allowed) {
      return NextResponse.json({ error: policyCheck.reason }, { status: 403 });
    }

    const dateStr = body.date || new Date().toISOString().split("T")[0];
    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
    const midDay = new Date(`${dateStr}T12:00:00.000Z`);
    const nowTime = formatCurrentTimeLabel();

    const existing = await prisma.staffAttendance.findFirst({
      where: {
        facultyId: body.facultyId,
        date: { gte: startOfDay, lte: endOfDay },
      },
    });

    const record = existing
      ? await prisma.staffAttendance.update({
          where: { id: existing.id },
          data: {
            status,
            verificationMethod: body.method,
            ...(body.action === "CHECKOUT"
              ? { checkOutTime: nowTime }
              : { checkInTime: existing.checkInTime || nowTime }),
            confidenceScore: typeof body.confidenceScore === "number" ? body.confidenceScore : null,
            remarks: body.remarks?.trim() || existing.remarks,
            markedBy: user.name || user.email || "Biometric Kiosk",
          },
        })
      : await prisma.staffAttendance.create({
          data: {
            facultyId: body.facultyId,
            date: midDay,
            status,
            verificationMethod: body.method,
            checkInTime: nowTime,
            confidenceScore: typeof body.confidenceScore === "number" ? body.confidenceScore : null,
            staffCategory: body.staffCategory || null,
            remarks: body.remarks?.trim() || null,
            markedBy: user.name || user.email || "Biometric Kiosk",
            collegeId,
          },
        });

    return NextResponse.json({ success: true, record, time: nowTime });
  } catch (error) {
    console.error("PATCH /api/staff-attendance error:", error);
    return NextResponse.json({ error: "Failed to process biometric staff check-in" }, { status: 500 });
  }
}
