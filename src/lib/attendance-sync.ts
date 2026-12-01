import { prisma } from "@/lib/prisma";
import { generateRollNumber } from "@/app/shared-actions";
import { inferBpsFromDesignation, inferStaffCategory } from "@/lib/staff-categories";

export interface AdmissionSyncResult {
  syncedStudentsCount: number;
  syncedEnrollmentsCount: number;
  totalApprovedAdmissions: number;
}

/**
 * Automatically converts APPROVED Admission records into registered Student + Enrollment rows
 * so Student Attendance stays live-synced with approved admissions without manual re-entry.
 */
export async function syncApprovedAdmissionsToStudents(
  collegeId?: string | null,
  filters?: {
    educationLevel?: string;
    programId?: string;
    session?: string;
  }
): Promise<AdmissionSyncResult> {
  const approvedAdmissions = await prisma.admission.findMany({
    where: {
      status: "APPROVED",
      isActive: true,
      ...(collegeId ? { collegeId } : {}),
      ...(filters?.educationLevel ? { educationLevel: filters.educationLevel } : {}),
      ...(filters?.programId ? { programId: filters.programId } : {}),
      ...(filters?.session && filters.session !== "ALL"
        ? {
            OR: [
              { session: filters.session },
              { session: { contains: filters.session } },
            ],
          }
        : {}),
    },
    include: {
      program: true,
    },
  });

  if (approvedAdmissions.length === 0) {
    return { syncedStudentsCount: 0, syncedEnrollmentsCount: 0, totalApprovedAdmissions: 0 };
  }

  const existingStudents = await prisma.student.findMany({
    where: {
      ...(collegeId ? { collegeId } : {}),
    },
    include: {
      user: { select: { email: true, name: true } },
    },
  });

  const existingCnicSet = new Set(
    existingStudents.map((s) => (s.cnic || "").trim()).filter(Boolean)
  );
  const existingEmailSet = new Set(
    existingStudents.map((s) => (s.user?.email || "").trim().toLowerCase()).filter(Boolean)
  );
  const existingSignatureSet = new Set(
    existingStudents.map(
      (s) =>
        `${(s.user?.name || "").trim().toLowerCase()}|${(s.fatherName || "").trim().toLowerCase()}|${s.programId || ""}|${s.session || ""}`
    )
  );

  let syncedStudentsCount = 0;
  let syncedEnrollmentsCount = 0;

  for (const adm of approvedAdmissions) {
    const cleanCnic = (adm.cnic || "").trim();
    const cleanEmail = (adm.email || "").trim().toLowerCase();
    const sig = `${adm.studentName.trim().toLowerCase()}|${adm.fatherName.trim().toLowerCase()}|${adm.programId || ""}|${adm.session || ""}`;

    if (
      (cleanCnic && existingCnicSet.has(cleanCnic)) ||
      (cleanEmail && existingEmailSet.has(cleanEmail)) ||
      existingSignatureSet.has(sig)
    ) {
      continue;
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        const rollNumber = await generateRollNumber(tx, adm);
        const targetEmail =
          cleanEmail && !existingEmailSet.has(cleanEmail)
            ? cleanEmail
            : `${rollNumber.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}_${Date.now().toString().slice(-4)}@cms.local`;

        // Double check user email uniqueness safely
        const emailExists = await tx.user.findUnique({ where: { email: targetEmail } });
        const finalEmail = emailExists
          ? `${rollNumber.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}_${Math.random().toString(36).slice(2, 6)}@cms.local`
          : targetEmail;

        const user = await tx.user.create({
          data: {
            email: finalEmail,
            name: adm.studentName,
            password: "password123",
            role: "STUDENT",
            collegeId: adm.collegeId || collegeId || null,
          },
        });

        let currentSemester: number | null = null;
        if (adm.educationLevel === "BS") {
          currentSemester =
            adm.bsAdmissionType === "BRIDGING_5TH"
              ? 5
              : adm.bsAdmissionType === "MIGRATION"
                ? adm.migrationSemester || 1
                : 1;
        }

        const student = await tx.student.create({
          data: {
            userId: user.id,
            rollNumber,
            educationLevel: adm.educationLevel,
            programId: adm.programId,
            groupId: adm.groupId,
            bsAdmissionType: adm.bsAdmissionType,
            currentSemester,
            cnic: adm.cnic,
            fatherName: adm.fatherName,
            contactNumber: adm.contactNumber,
            residentAddress: adm.residentAddress,
            customFields: adm.customFields,
            session: adm.session,
            bscGroup: adm.bscGroup,
            bscObtained: adm.bscObtained,
            bscTotal: adm.bscTotal,
            bscYear: adm.bscYear,
            bscBoard: adm.bscBoard,
            collegeId: adm.collegeId || collegeId || null,
          },
        });

        let enrollCount = 0;
        if (adm.educationLevel === "BS" && adm.programId && currentSemester) {
          const semCourses = await tx.course.findMany({
            where: {
              programId: adm.programId,
              semester: currentSemester,
              isActive: true,
              ...(adm.session ? { OR: [{ session: adm.session }, { session: "ALL" }] } : {}),
            },
            select: { id: true },
          });

          if (semCourses.length > 0) {
            await tx.enrollment.createMany({
              data: semCourses.map((c) => ({
                studentId: student.id,
                courseId: c.id,
                semester: currentSemester,
                status: "ACTIVE",
                isActive: true,
              })),
              skipDuplicates: true,
            });
            enrollCount = semCourses.length;
          }
        }

        return { student, email: finalEmail, enrollCount };
      });

      if (cleanCnic) existingCnicSet.add(cleanCnic);
      existingEmailSet.add(created.email);
      existingSignatureSet.add(sig);
      syncedStudentsCount++;
      syncedEnrollmentsCount += created.enrollCount;
    } catch (syncErr) {
      console.warn("Admission sync notice:", syncErr);
    }
  }

  return {
    syncedStudentsCount,
    syncedEnrollmentsCount,
    totalApprovedAdmissions: approvedAdmissions.length,
  };
}

export interface SyncedStaffRecord {
  facultyId: string;
  name: string;
  email: string;
  fatherName: string | null;
  designation: string | null;
  departmentName: string | null;
  departmentId: string | null;
  staffCategory: "TEACHING" | "NON_TEACHING";
  bpsScale: string | null;
  officeSection: string | null;
  personalNo: string | null;
  cnic: string | null;
  photo: string | null;
  isActive: boolean;
  onOfficialLeave: boolean;
  leaveSummary: string | null;
}

/**
 * Fetches complete Staff & Faculty directory (Teaching + Non-Teaching) synced with FACULTY_EXTRA_* settings
 * and evaluates any active sanctioned leave dossier on the given attendance date.
 */
export async function getSyncedStaffDirectory(
  collegeId?: string | null,
  attendanceDateStr?: string
): Promise<SyncedStaffRecord[]> {
  const facultyList = await prisma.faculty.findMany({
    where: {
      ...(collegeId ? { collegeId } : {}),
    },
    include: {
      user: { select: { name: true, email: true } },
      department: { select: { id: true, name: true } },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });

  const extraSettings = await prisma.systemSetting.findMany({
    where: { key: { startsWith: "FACULTY_EXTRA_" } },
  });

  const extraMap: Record<string, Record<string, unknown>> = {};
  for (const row of extraSettings) {
    try {
      extraMap[row.key.replace("FACULTY_EXTRA_", "")] = JSON.parse(row.value) as Record<
        string,
        unknown
      >;
    } catch {}
  }

  const targetDateMs = attendanceDateStr
    ? new Date(`${attendanceDateStr}T12:00:00.000Z`).getTime()
    : Date.now();

  const records: SyncedStaffRecord[] = [];

  for (const f of facultyList) {
    const extra = extraMap[f.id] || {};
    const category = inferStaffCategory(
      f.designation,
      typeof extra.staffCategory === "string"
        ? extra.staffCategory
        : f.educationLevel === "NON_TEACHING"
          ? "NON_TEACHING"
          : undefined
    );
    const bpsScale = inferBpsFromDesignation(
      f.designation,
      typeof extra.bpsScale === "string" ? extra.bpsScale : null
    );

    const leaveDossier =
      extra.leaveDossier && typeof extra.leaveDossier === "object"
        ? (extra.leaveDossier as Record<string, unknown>)
        : null;

    let onOfficialLeave = !f.isActive && Boolean(leaveDossier);
    let leaveSummary: string | null = null;

    if (leaveDossier && !f.isActive) {
      const startStr = typeof leaveDossier.startDate === "string" ? leaveDossier.startDate : null;
      const endStr = typeof leaveDossier.endDate === "string" ? leaveDossier.endDate : null;
      const startMs = startStr ? new Date(`${startStr}T00:00:00.000Z`).getTime() : null;
      const endMs = endStr ? new Date(`${endStr}T23:59:59.999Z`).getTime() : null;
      if (startMs && targetDateMs < startMs) onOfficialLeave = false;
      if (endMs && targetDateMs > endMs) onOfficialLeave = false;
      if (onOfficialLeave) {
        const leaveType =
          typeof leaveDossier.leaveType === "string"
            ? leaveDossier.leaveType.replace(/_/g, " ")
            : "Official Leave";
        leaveSummary = endStr ? `${leaveType} (until ${endStr})` : leaveType;
      }
    }

    // Keep active staff + staff currently on official sanctioned leave
    if (!f.isActive && !onOfficialLeave) continue;

    records.push({
      facultyId: f.id,
      name: f.user?.name || "Staff Member",
      email: f.user?.email || "",
      fatherName: f.fatherName || null,
      designation: f.designation || null,
      departmentName:
        f.department?.name ||
        (typeof extra.officeSection === "string" && extra.officeSection
          ? extra.officeSection
          : category === "NON_TEACHING"
            ? "Non-Teaching / Admin Staff"
            : null),
      departmentId: f.departmentId || null,
      staffCategory: category,
      bpsScale: bpsScale || null,
      officeSection: typeof extra.officeSection === "string" ? extra.officeSection : null,
      personalNo: typeof extra.personalNo === "string" ? extra.personalNo : null,
      cnic: typeof extra.cnic === "string" ? extra.cnic : null,
      photo: typeof extra.photo === "string" ? extra.photo : null,
      isActive: f.isActive,
      onOfficialLeave,
      leaveSummary,
    });
  }

  return records;
}
