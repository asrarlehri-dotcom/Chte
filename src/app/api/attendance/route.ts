import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { compareRollNumbers } from "@/lib/domainParsers";
import { syncApprovedAdmissionsToStudents } from "@/lib/attendance-sync";
import { getCollegeAttendancePolicy } from "@/lib/attendance-policy-server";
import {
  AttendanceStatus,
  VerificationMethod,
  canAcceptAttendanceMethod,
} from "@/lib/attendance-policy";
import {
  SessionUserContext,
  authorizeClassAttendanceAction,
  isFacultyOnlyRole,
  resolveClassConcernedContext,
} from "@/lib/attendance-class-auth";

function formatCurrentTimeLabel(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function extractPhotoFromCustomFields(customFields?: string | null): string | null {
  if (!customFields) return null;
  try {
    const parsed = JSON.parse(customFields) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (
        typeof v === "string" &&
        (k.toLowerCase().includes("photo") || k.toLowerCase().includes("image")) &&
        (v.startsWith("data:image") || v.startsWith("/") || v.startsWith("http"))
      ) {
        return v;
      }
    }
  } catch {}
  return null;
}

function buildClassAttendanceScopeWhere(params: {
  courseId?: string | null;
  subjectId?: string | null;
  timetableId?: string | null;
}) {
  if (params.courseId) {
    return {
      courseId: params.courseId,
      ...(params.timetableId ? { timetableId: params.timetableId } : {}),
    };
  }
  if (params.subjectId) {
    return {
      subjectId: params.subjectId,
      ...(params.timetableId ? { timetableId: params.timetableId } : {}),
    };
  }
  return {
    courseId: null,
    subjectId: null,
  };
}

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserContext;
    const isCentral = user.role === "CHTE_ADMIN" || user.role === "SUPER_ADMIN";
    const { searchParams } = new URL(request.url);

    const educationLevel = searchParams.get("educationLevel") || "BS";
    const programId = searchParams.get("programId") || "";
    const sessionFilter = searchParams.get("session") || "";
    const semesterParam = searchParams.get("semester") || "";
    const semesterNum = semesterParam ? parseInt(semesterParam, 10) : 0;
    const rawCourseId = searchParams.get("courseId") || "";
    const courseId = rawCourseId && rawCourseId !== "DAILY_CLASS" ? rawCourseId : "";
    const subjectId = searchParams.get("subjectId") || "";
    const timetableId = searchParams.get("timetableId") || "";
    const facultyIdParam = searchParams.get("facultyId") || "";
    const groupId = searchParams.get("groupId") || "";
    const dateStr = searchParams.get("date") || new Date().toISOString().split("T")[0];
    const mode = searchParams.get("mode") || "daily";
    const wantMeta = searchParams.get("meta") === "1";
    const doSync = searchParams.get("sync") !== "false";
    const facultyAuthToken =
      request.headers.get("x-faculty-auth-token") || searchParams.get("facultyAuthToken") || "";

    const collegeId =
      searchParams.get("collegeId") ||
      (!isCentral ? user.collegeId || null : null);

    const [policy, classCtx] = await Promise.all([
      getCollegeAttendancePolicy(collegeId),
      resolveClassConcernedContext({
        educationLevel,
        courseId: courseId || null,
        subjectId: subjectId || null,
        timetableId: timetableId || null,
        facultyId: facultyIdParam || null,
      }),
    ]);

    const viewAuth = await authorizeClassAttendanceAction({
      sessionUser: user,
      classCtx,
      policy,
      action: "VIEW",
      facultyAuthToken,
    });

    const isClassScoped = Boolean(classCtx.courseId || classCtx.subjectId || classCtx.timetableId);
    if (!viewAuth.allowed) {
      if (isFacultyOnlyRole(user.role) && !isClassScoped) {
        return NextResponse.json({
          records: [],
          analytics: [],
          policy,
          syncSummary: { syncedStudentsCount: 0, syncedEnrollmentsCount: 0, totalApprovedAdmissions: 0 },
          classContext: {
            courseId: null,
            subjectId: null,
            timetableId: null,
            courseTitle: null,
            programId: null,
            programName: null,
            concernedFaculty: null,
            canMarkAttendance: false,
            requiresFacultyAuth: false,
            requiresClassSelection: true,
            markBlockReason: viewAuth.error || "Select one of your assigned classes.",
            actingFacultyName: null,
          },
        });
      }
      return NextResponse.json({ error: viewAuth.error || "Access denied" }, { status: viewAuth.statusCode || 403 });
    }

    const markAuth = await authorizeClassAttendanceAction({
      sessionUser: user,
      classCtx,
      policy,
      action: "MARK",
      facultyAuthToken,
    });

    const effectiveProgramForSync =
      (programId && programId !== "ALL" ? programId : classCtx.programId) || undefined;

    const syncSummary = doSync
      ? await syncApprovedAdmissionsToStudents(collegeId, {
          educationLevel,
          ...(effectiveProgramForSync ? { programId: effectiveProgramForSync } : {}),
          ...(sessionFilter && sessionFilter !== "ALL" ? { session: sessionFilter } : {}),
        })
      : { syncedStudentsCount: 0, syncedEnrollmentsCount: 0, totalApprovedAdmissions: 0 };

    // Build student cohort matching class or cohort filters
    let cohortStudents: Array<{
      id: string;
      rollNumber: string;
      name: string;
      fatherName: string | null;
      session: string | null;
      semester: number | null;
      programId: string | null;
      programName: string | null;
      groupId: string | null;
      groupName: string | null;
      customFields: string | null;
    }> = [];

    if (educationLevel === "BS" && courseId) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, semester: true, programId: true, session: true },
      });

      if (course) {
        const matchingStudents = await prisma.student.findMany({
          where: {
            isActive: true,
            educationLevel: "BS",
            ...(collegeId ? { collegeId } : {}),
            programId: course.programId,
            OR: [
              { currentSemester: course.semester },
              { currentSemester: { gte: course.semester } },
            ],
            ...(course.session && course.session !== "ALL"
              ? {
                  AND: [
                    {
                      OR: [
                        { session: course.session },
                        { session: { contains: course.session } },
                      ],
                    },
                  ],
                }
              : {}),
          },
          select: { id: true },
        });

        const existingEnrollments = await prisma.enrollment.findMany({
          where: { courseId: course.id },
          select: { studentId: true },
        });
        const enrolledSet = new Set(existingEnrollments.map((e) => e.studentId));
        const missingStudents = matchingStudents.filter((s) => !enrolledSet.has(s.id));

        if (missingStudents.length > 0) {
          await prisma.enrollment.createMany({
            data: missingStudents.map((st) => ({
              studentId: st.id,
              courseId: course.id,
              semester: course.semester,
              status: "ACTIVE",
              isActive: true,
            })),
            skipDuplicates: true,
          });
        }
      }

      const enrollments = await prisma.enrollment.findMany({
        where: {
          courseId,
          status: "ACTIVE",
          student: {
            isActive: true,
            ...(collegeId ? { collegeId } : {}),
            ...(programId && programId !== "ALL" ? { programId } : {}),
          },
        },
        include: {
          student: {
            include: {
              user: { select: { name: true } },
              program: { select: { id: true, name: true } },
              group: { select: { id: true, name: true } },
            },
          },
        },
      });

      cohortStudents = enrollments.map((e) => ({
        id: e.student.id,
        rollNumber: e.student.rollNumber,
        name: e.student.user?.name || "Student",
        fatherName: e.student.fatherName,
        session: e.student.session,
        semester: e.student.currentSemester,
        programId: e.student.programId,
        programName: e.student.program?.name || null,
        groupId: e.student.groupId,
        groupName: e.student.group?.name || null,
        customFields: e.student.customFields,
      }));
    } else {
      let resolvedGroupId = groupId && groupId !== "ALL" ? groupId : "";
      let resolvedProgId = programId && programId !== "ALL" ? programId : "";
      if (educationLevel === "INTERMEDIATE" && subjectId) {
        const subj = await prisma.subject.findUnique({
          where: { id: subjectId },
          include: { group: { select: { id: true, programId: true } } },
        });
        if (subj?.group) {
          resolvedGroupId = resolvedGroupId || subj.group.id;
          resolvedProgId = resolvedProgId || subj.group.programId;
        }
      }

      const list = await prisma.student.findMany({
        where: {
          isActive: true,
          educationLevel,
          ...(collegeId ? { collegeId } : {}),
          ...(resolvedProgId ? { programId: resolvedProgId } : {}),
          ...(resolvedGroupId ? { groupId: resolvedGroupId } : {}),
          ...(semesterNum > 0 ? { currentSemester: semesterNum } : {}),
          ...(sessionFilter && sessionFilter !== "ALL"
            ? {
                OR: [
                  { session: sessionFilter },
                  { session: { contains: sessionFilter } },
                ],
              }
            : {}),
        },
        include: {
          user: { select: { name: true } },
          program: { select: { id: true, name: true } },
          group: { select: { id: true, name: true } },
        },
      });

      cohortStudents = list.map((s) => ({
        id: s.id,
        rollNumber: s.rollNumber,
        name: s.user?.name || "Student",
        fatherName: s.fatherName,
        session: s.session,
        semester: s.currentSemester,
        programId: s.programId,
        programName: s.program?.name || null,
        groupId: s.groupId,
        groupName: s.group?.name || null,
        customFields: s.customFields,
      }));
    }

    cohortStudents.sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));
    const studentIds = cohortStudents.map((s) => s.id);
    const classScopeWhere = buildClassAttendanceScopeWhere({
      courseId: courseId || null,
      subjectId: subjectId || null,
      timetableId: timetableId || null,
    });

    const classContextMeta = {
      courseId: classCtx.courseId,
      subjectId: classCtx.subjectId,
      timetableId: classCtx.timetableId,
      courseTitle: classCtx.courseTitle,
      programId: classCtx.programId,
      programName: classCtx.programName,
      concernedFaculty: classCtx.concernedFaculty,
      canMarkAttendance: markAuth.allowed,
      requiresFacultyAuth: Boolean(markAuth.requiresFacultyAuth),
      requiresClassSelection: false,
      markBlockReason: markAuth.allowed ? null : markAuth.error || null,
      actingFacultyName: markAuth.allowed ? markAuth.markedByLabel : null,
    };

    // ANALYTICS MODE
    if (mode === "analytics") {
      const fromStr = searchParams.get("from") || `${dateStr.slice(0, 7)}-01`;
      const toStr = searchParams.get("to") || dateStr;
      const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
      const toDate = new Date(`${toStr}T23:59:59.999Z`);

      const rangeAtt = studentIds.length
        ? await prisma.attendance.findMany({
            where: {
              isActive: true,
              studentId: { in: studentIds },
              educationLevel,
              ...(courseId ? { courseId } : {}),
              ...(subjectId ? { subjectId } : {}),
              ...(timetableId ? { timetableId } : {}),
              date: { gte: fromDate, lte: toDate },
            },
          })
        : [];

      const byStudent = new Map<string, typeof rangeAtt>();
      for (const r of rangeAtt) {
        const arr = byStudent.get(r.studentId) || [];
        arr.push(r);
        byStudent.set(r.studentId, arr);
      }

      const analytics = cohortStudents.map((s) => {
        const rows = byStudent.get(s.id) || [];
        const presentCount = rows.filter((r) => r.status === "PRESENT").length;
        const absentCount = rows.filter((r) => r.status === "ABSENT").length;
        const leaveCount = rows.filter((r) => r.status === "LEAVE").length;
        const totalDays = rows.length;
        const percentage = totalDays > 0 ? Number(((presentCount / totalDays) * 100).toFixed(1)) : 100;
        const manualCount = rows.filter((r) => (r.verificationMethod || "MANUAL") === "MANUAL").length;
        const fingerprintCount = rows.filter((r) => r.verificationMethod === "FINGERPRINT").length;
        const faceCount = rows.filter((r) => r.verificationMethod === "FACE").length;

        return {
          studentId: s.id,
          rollNumber: s.rollNumber,
          name: s.name,
          programName: s.programName,
          semester: s.semester,
          session: s.session,
          totalDays,
          presentCount,
          absentCount,
          leaveCount,
          percentage,
          manualCount,
          fingerprintCount,
          faceCount,
          shortAttendance: totalDays > 0 && percentage < 75,
        };
      });

      return NextResponse.json({
        analytics,
        policy,
        syncSummary,
        classContext: classContextMeta,
        from: fromStr,
        to: toStr,
      });
    }

    // DAILY MODE
    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);

    const [attendanceRows, bioProfiles] = await Promise.all([
      studentIds.length > 0
        ? prisma.attendance.findMany({
            where: {
              isActive: true,
              studentId: { in: studentIds },
              educationLevel,
              ...classScopeWhere,
              date: { gte: startOfDay, lte: endOfDay },
            },
          })
        : Promise.resolve([]),
      studentIds.length > 0
        ? prisma.biometricProfile.findMany({
            where: {
              isActive: true,
              subjectType: "STUDENT",
              subjectId: { in: studentIds },
            },
          })
        : Promise.resolve([]),
    ]);

    const bioMap = new Map(bioProfiles.map((b) => [b.subjectId, b]));
    const attMap = new Map(attendanceRows.map((a) => [a.studentId, a]));

    const records = cohortStudents.map((s) => {
      const att = attMap.get(s.id);
      const bio = bioMap.get(s.id);
      let faceDescriptor: number[] | null = null;
      if (bio?.faceDescriptorJson) {
        try {
          const parsed = JSON.parse(bio.faceDescriptorJson);
          if (Array.isArray(parsed)) faceDescriptor = parsed;
        } catch {}
      }
      const admissionPhoto = extractPhotoFromCustomFields(s.customFields);

      return {
        studentId: s.id,
        rollNumber: s.rollNumber,
        name: s.name,
        fatherName: s.fatherName,
        session: s.session,
        semester: s.semester,
        programId: s.programId,
        programName: s.programName,
        groupName: s.groupName,
        photoUrl: bio?.facePhotoUrl || admissionPhoto || null,
        status: (att?.status as AttendanceStatus) || "PRESENT",
        isMarked: Boolean(att),
        verificationMethod: (att?.verificationMethod as VerificationMethod) || "MANUAL",
        remarks: att?.remarks || "",
        checkInTime: att?.checkInTime || null,
        confidenceScore: att?.confidenceScore ?? null,
        markedBy: att?.markedBy || null,
        hasFace: Boolean(faceDescriptor && faceDescriptor.length > 0),
        faceDescriptor,
        hasFingerprint: Boolean(bio?.webauthnCredentialId || bio?.fingerprintTemplateId),
        webauthnCredentialId: bio?.webauthnCredentialId || null,
        fingerprintTemplateId: bio?.fingerprintTemplateId || null,
      };
    });

    if (wantMeta) {
      return NextResponse.json({
        records,
        policy,
        syncSummary,
        classContext: classContextMeta,
      });
    }
    return NextResponse.json(records);
  } catch (error) {
    console.error("GET /api/attendance error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserContext;
    const body = (await request.json()) as {
      educationLevel?: string;
      date?: string;
      courseId?: string;
      subjectId?: string;
      timetableId?: string;
      facultyId?: string;
      facultyAuthToken?: string;
      programId?: string;
      session?: string;
      semester?: number | string;
      groupId?: string;
      records?: Array<{
        studentId: string;
        status: AttendanceStatus;
        verificationMethod?: VerificationMethod;
        remarks?: string;
        checkInTime?: string | null;
        confidenceScore?: number | null;
      }>;
    };

    const educationLevel = body.educationLevel || "BS";
    const dateStr = body.date;
    const rawCourseId = body.courseId || "";
    const courseId = rawCourseId && rawCourseId !== "DAILY_CLASS" ? rawCourseId : null;
    const subjectId = body.subjectId || null;
    const timetableId = body.timetableId || null;
    const records = body.records;
    const facultyAuthToken =
      request.headers.get("x-faculty-auth-token") || body.facultyAuthToken || null;

    if (!dateStr || !Array.isArray(records)) {
      return NextResponse.json({ error: "Missing date or records" }, { status: 400 });
    }

    const classCtx = await resolveClassConcernedContext({
      educationLevel,
      courseId,
      subjectId,
      timetableId,
      facultyId: body.facultyId || null,
    });

    const collegeId = user.collegeId || classCtx.collegeId || null;
    const policy = await getCollegeAttendancePolicy(collegeId);

    const authCheck = await authorizeClassAttendanceAction({
      sessionUser: user,
      classCtx,
      policy,
      action: "MARK",
      facultyAuthToken,
    });

    if (!authCheck.allowed) {
      return NextResponse.json(
        {
          error: authCheck.error,
          requiresFacultyAuth: authCheck.requiresFacultyAuth,
          concernedFaculty: authCheck.concernedFaculty,
        },
        { status: authCheck.statusCode || 403 }
      );
    }

    for (const r of records) {
      const method: VerificationMethod = r.verificationMethod || "MANUAL";
      const status: AttendanceStatus = r.status || "PRESENT";
      const check = canAcceptAttendanceMethod(policy, "STUDENT", method, status);
      if (!check.allowed) {
        return NextResponse.json({ error: check.reason }, { status: 403 });
      }
    }

    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
    const midDay = new Date(`${dateStr}T12:00:00.000Z`);
    const targetStudentIds = records.map((r) => r.studentId);
    const parsedSem = body.semester ? parseInt(String(body.semester), 10) : null;
    const classScopeWhere = buildClassAttendanceScopeWhere({
      courseId,
      subjectId,
      timetableId,
    });
    const resolvedFacultyId = classCtx.concernedFaculty?.id || authCheck.actingFacultyId || null;

    await prisma.$transaction(async (tx) => {
      if (targetStudentIds.length > 0) {
        await tx.attendance.deleteMany({
          where: {
            studentId: { in: targetStudentIds },
            educationLevel,
            ...classScopeWhere,
            date: { gte: startOfDay, lte: endOfDay },
          },
        });
      }

      if (records.length > 0) {
        await tx.attendance.createMany({
          data: records.map((r) => ({
            studentId: r.studentId,
            status: r.status || "PRESENT",
            date: midDay,
            educationLevel,
            courseId,
            subjectId,
            timetableId,
            facultyId: resolvedFacultyId,
            programId:
              body.programId && body.programId !== "ALL"
                ? body.programId
                : classCtx.programId || null,
            session: body.session && body.session !== "ALL" ? body.session : null,
            semester: parsedSem && !Number.isNaN(parsedSem) ? parsedSem : null,
            verificationMethod: r.verificationMethod || "MANUAL",
            remarks: r.remarks?.trim() || null,
            checkInTime: r.checkInTime || (r.status === "PRESENT" ? formatCurrentTimeLabel() : null),
            confidenceScore: typeof r.confidenceScore === "number" ? r.confidenceScore : null,
            markedBy: authCheck.markedByLabel,
            markedByFacultyId: authCheck.actingFacultyId,
            markedByUserId: authCheck.actingUserId,
            collegeId,
          })),
        });
      }
    });

    return NextResponse.json({
      success: true,
      count: records.length,
      markedBy: authCheck.markedByLabel,
      facultyId: resolvedFacultyId,
    });
  } catch (error) {
    console.error("POST /api/attendance error:", error);
    return NextResponse.json({ error: "Failed to save student attendance" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserContext;
    const body = (await request.json()) as {
      studentId: string;
      educationLevel?: string;
      date?: string;
      courseId?: string;
      subjectId?: string;
      timetableId?: string;
      facultyId?: string;
      facultyAuthToken?: string;
      programId?: string;
      session?: string;
      semester?: number | string;
      method: VerificationMethod;
      status?: AttendanceStatus;
      confidenceScore?: number;
      remarks?: string;
    };

    if (!body.studentId || !body.method) {
      return NextResponse.json({ error: "studentId and verification method required" }, { status: 400 });
    }

    const rawCourseId = body.courseId || "";
    const courseId = rawCourseId && rawCourseId !== "DAILY_CLASS" ? rawCourseId : null;
    const subjectId = body.subjectId || null;
    const timetableId = body.timetableId || null;
    const educationLevel = body.educationLevel || "BS";
    const facultyAuthToken =
      request.headers.get("x-faculty-auth-token") || body.facultyAuthToken || null;

    const classCtx = await resolveClassConcernedContext({
      educationLevel,
      courseId,
      subjectId,
      timetableId,
      facultyId: body.facultyId || null,
    });

    const collegeId = user.collegeId || classCtx.collegeId || null;
    const policy = await getCollegeAttendancePolicy(collegeId);
    const status: AttendanceStatus = body.status || "PRESENT";

    const authCheck = await authorizeClassAttendanceAction({
      sessionUser: user,
      classCtx,
      policy,
      action: "MARK",
      facultyAuthToken,
    });

    if (!authCheck.allowed) {
      return NextResponse.json(
        {
          error: authCheck.error,
          requiresFacultyAuth: authCheck.requiresFacultyAuth,
          concernedFaculty: authCheck.concernedFaculty,
        },
        { status: authCheck.statusCode || 403 }
      );
    }

    const policyCheck = canAcceptAttendanceMethod(policy, "STUDENT", body.method, status);
    if (!policyCheck.allowed) {
      return NextResponse.json({ error: policyCheck.reason }, { status: 403 });
    }

    const dateStr = body.date || new Date().toISOString().split("T")[0];
    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
    const midDay = new Date(`${dateStr}T12:00:00.000Z`);
    const parsedSem = body.semester ? parseInt(String(body.semester), 10) : null;
    const checkInTime = formatCurrentTimeLabel();
    const classScopeWhere = buildClassAttendanceScopeWhere({
      courseId,
      subjectId,
      timetableId,
    });
    const resolvedFacultyId = classCtx.concernedFaculty?.id || authCheck.actingFacultyId || null;

    const existing = await prisma.attendance.findFirst({
      where: {
        studentId: body.studentId,
        educationLevel,
        ...classScopeWhere,
        date: { gte: startOfDay, lte: endOfDay },
      },
    });

    const record = existing
      ? await prisma.attendance.update({
          where: { id: existing.id },
          data: {
            status,
            verificationMethod: body.method,
            checkInTime,
            confidenceScore: typeof body.confidenceScore === "number" ? body.confidenceScore : null,
            remarks: body.remarks?.trim() || existing.remarks,
            facultyId: resolvedFacultyId,
            subjectId,
            timetableId,
            markedBy: authCheck.markedByLabel,
            markedByFacultyId: authCheck.actingFacultyId,
            markedByUserId: authCheck.actingUserId,
          },
        })
      : await prisma.attendance.create({
          data: {
            studentId: body.studentId,
            status,
            date: midDay,
            educationLevel,
            courseId,
            subjectId,
            timetableId,
            facultyId: resolvedFacultyId,
            programId:
              body.programId && body.programId !== "ALL"
                ? body.programId
                : classCtx.programId || null,
            session: body.session && body.session !== "ALL" ? body.session : null,
            semester: parsedSem && !Number.isNaN(parsedSem) ? parsedSem : null,
            verificationMethod: body.method,
            checkInTime,
            confidenceScore: typeof body.confidenceScore === "number" ? body.confidenceScore : null,
            remarks: body.remarks?.trim() || null,
            markedBy: authCheck.markedByLabel,
            markedByFacultyId: authCheck.actingFacultyId,
            markedByUserId: authCheck.actingUserId,
            collegeId,
          },
        });

    return NextResponse.json({
      success: true,
      record,
      checkInTime,
      markedBy: authCheck.markedByLabel,
    });
  } catch (error) {
    console.error("PATCH /api/attendance error:", error);
    return NextResponse.json({ error: "Failed to check in student" }, { status: 500 });
  }
}
