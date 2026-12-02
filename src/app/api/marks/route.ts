import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { compareRollNumbers } from "@/lib/domainParsers";
import { autoPromoteStudentsForCourseOrSemester } from "@/lib/promotionHelper";
import { checkPermission, MODULES, ACTIONS } from "@/lib/permissions";

const FACULTY_ROLES = ["BS_FACULTY", "INTER_FACULTY", "FACULTY", "TEACHER"];

/**
 * Get the Faculty record for the currently logged-in user.
 * Returns null if the user is not a faculty member.
 */
async function getFacultyForSession(sessionUser: any) {
  if (!sessionUser?.id) return null;
  return prisma.faculty.findUnique({ where: { userId: sessionUser.id } });
}

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const courseId = searchParams.get("courseId") || undefined;
    const studentId = searchParams.get("studentId") || undefined;
    const userRole = (session.user as any)?.role || "";
    const sessionCollegeId = ((session.user as any)?.collegeId as string | null) ?? null;

    const canView =
      (await checkPermission(userRole, MODULES.BS_MARKS, ACTIONS.VIEW, sessionCollegeId)) ||
      (await checkPermission(userRole, MODULES.BS_RESULTS, ACTIONS.VIEW, sessionCollegeId));
    if (!canView) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // ── Backend faculty restriction ──────────────────────────────────────────
    // If the user is BS_FACULTY (or similar), they can ONLY access marks for
    // courses where Course.facultyId === their Faculty.id
    if (FACULTY_ROLES.includes(userRole)) {
      const faculty = await getFacultyForSession(session.user);
      if (!faculty)
        return NextResponse.json({ error: "Faculty profile not found" }, { status: 403 });

      // If a specific courseId is requested, verify it belongs to this faculty
      if (courseId) {
        const course = await prisma.course.findUnique({ where: { id: courseId } });
        if (!course || course.facultyId !== faculty.id)
          return NextResponse.json({ error: "Access denied: This course is not assigned to you." }, { status: 403 });
      }

      // Fetch marks only for courses assigned to this faculty
      const facultyCourseIds = await prisma.course
        .findMany({ where: { facultyId: faculty.id }, select: { id: true } })
        .then((cs) => cs.map((c) => c.id));

      const marks = await prisma.marks.findMany({
        where: {
          courseId: { in: facultyCourseIds },
          ...(courseId && { courseId }),
          ...(studentId && { studentId }),
        },
        include: {
          student: { include: { user: true } },
          course: true,
        },
        orderBy: { student: { rollNumber: "asc" } },
      });
      marks.sort((a, b) => {
        const rollDiff = compareRollNumbers(a.student?.rollNumber, b.student?.rollNumber);
        if (rollDiff !== 0) return rollDiff;
        return (a.student?.user?.name || "").localeCompare(b.student?.user?.name || "");
      });
      return NextResponse.json(marks);
    }

    const collegeFilter = (sessionCollegeId && userRole !== "CHTE_ADMIN" && userRole !== "SUPER_ADMIN")
      ? sessionCollegeId
      : undefined;

    // Admin/Controller — scoped to college if applicable
    const marks = await prisma.marks.findMany({
      where: {
        ...(courseId && { courseId }),
        ...(studentId && { studentId }),
        ...(collegeFilter && {
          student: { collegeId: collegeFilter },
        }),
      },
      include: {
        student: { include: { user: true } },
        course: true,
      },
      orderBy: { student: { rollNumber: "asc" } },
    });
    marks.sort((a, b) => {
      const rollDiff = compareRollNumbers(a.student?.rollNumber, b.student?.rollNumber);
      if (rollDiff !== 0) return rollDiff;
      return (a.student?.user?.name || "").localeCompare(b.student?.user?.name || "");
    });
    return NextResponse.json(marks);
  } catch {
    return NextResponse.json({ error: "Failed to fetch marks" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = ((session?.user as any)?.role as string) || "";
    const sessionCollegeId = ((session?.user as any)?.collegeId as string | null) ?? null;
    if (!session || !userRole)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const canEditMarks =
      (await checkPermission(userRole, MODULES.BS_MARKS, ACTIONS.ADD, sessionCollegeId)) ||
      (await checkPermission(userRole, MODULES.BS_MARKS, ACTIONS.EDIT, sessionCollegeId));
    if (!canEditMarks)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const {
      studentId,
      courseId,
      assignmentMarks,
      quizMarks,
      practicalMarks,
      midtermMarks,
      finalMarks,
      thesisMarks,
      vivaMarks,
      totalMarks,
      status,
      isLocked,
    } = await req.json();

    if (!studentId || !courseId)
      return NextResponse.json({ error: "studentId and courseId required" }, { status: 400 });

    const isAdmin = !FACULTY_ROLES.includes(userRole);

    if (sessionCollegeId && userRole !== "CHTE_ADMIN" && userRole !== "SUPER_ADMIN") {
      const student = await prisma.student.findUnique({
        where: { id: studentId },
        select: { collegeId: true },
      });
      if (student?.collegeId && student.collegeId !== sessionCollegeId) {
        return NextResponse.json({ error: "Forbidden: You cannot modify marks of another college" }, { status: 403 });
      }
    }

    // ── Backend faculty restriction ──────────────────────────────────────────
    if (!isAdmin) {
      const faculty = await getFacultyForSession(session.user);
      if (!faculty)
        return NextResponse.json({ error: "Faculty profile not found" }, { status: 403 });

      const course = await prisma.course.findUnique({ where: { id: courseId } });
      if (!course || course.facultyId !== faculty.id)
        return NextResponse.json({ error: "Access denied: This course is not assigned to you." }, { status: 403 });

      // ── Date-gate: Result entry opens 1 day after exam date ──────────────
      // Check for a finalized datesheet entry for this course
      const datesheetEntry = await prisma.datesheet.findFirst({
        where: { courseId, isFinalized: true },
        orderBy: { date: "desc" },
      });

      if (datesheetEntry) {
        const examDate = new Date(datesheetEntry.date);
        const unlockDate = new Date(examDate);
        unlockDate.setDate(unlockDate.getDate() + 1);
        unlockDate.setHours(0, 0, 0, 0);

        const now = new Date();
        if (now < unlockDate) {
          const hoursLeft = Math.ceil((unlockDate.getTime() - now.getTime()) / (1000 * 60 * 60));
          return NextResponse.json({
            error: `Result entry is locked until 1 day after the exam (${unlockDate.toLocaleDateString()}). Opens in ~${hoursLeft} hour(s).`,
            locked: true,
            unlockDate: unlockDate.toISOString(),
            examDate: examDate.toISOString(),
          }, { status: 403 });
        }
      }
    }

    const isAbsent = status === "ABSENT";
    const assignment = isAbsent ? 0 : parseFloat(assignmentMarks || 0);
    const quiz = isAbsent ? 0 : parseFloat(quizMarks || 0);
    const practical = isAbsent ? 0 : parseFloat(practicalMarks || 0);
    const midterm = isAbsent ? 0 : parseFloat(thesisMarks !== undefined ? thesisMarks : (midtermMarks || 0));
    const final = isAbsent ? 0 : parseFloat(vivaMarks !== undefined ? vivaMarks : (finalMarks || 0));
    const obtained = isAbsent ? 0 : (assignment + quiz + practical + midterm + final);
    const total = parseFloat(totalMarks || 100);

    const dataPayload: any = {
      assignmentMarks: assignment,
      quizMarks: quiz,
      practicalMarks: practical,
      midtermMarks: midterm,
      finalMarks: final,
      obtainedMarks: obtained,
      totalMarks: total,
      status: status || "SAVED",
      ...(isLocked !== undefined && { isLocked: Boolean(isLocked) }),
    };

    const existing = await prisma.marks.findFirst({ where: { studentId, courseId } });

    const marksRecord = existing
      ? await prisma.marks.update({
          where: { id: existing.id },
          data: dataPayload,
          include: { student: { include: { user: true } }, course: true },
        })
      : await prisma.marks.create({
          data: { studentId, courseId, ...dataPayload },
          include: { student: { include: { user: true } }, course: true },
        });

    if (status !== undefined) {
      try {
        await prisma.$executeRawUnsafe(
          `UPDATE "Marks" SET "status" = $1 WHERE "id" = $2`,
          String(status),
          marksRecord.id
        );
        (marksRecord as any).status = status;
      } catch {
        // Ignored if column doesn't exist
      }
    }

    // Also record / sync paper attendance in Attendance table
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const existingAttendance = await prisma.attendance.findFirst({
        where: { studentId, courseId, date: today }
      });
      if (existingAttendance) {
        await prisma.attendance.update({
          where: { id: existingAttendance.id },
          data: { status: isAbsent ? "ABSENT" : "PRESENT" }
        });
      } else {
        await prisma.attendance.create({
          data: {
            studentId,
            courseId,
            date: today,
            status: isAbsent ? "ABSENT" : "PRESENT",
            educationLevel: "BS"
          }
        });
      }
    } catch {
      // Attendance sync fallback
    }

    // Auto-promote student to next semester if eligible and enroll in next courses
    try {
      await autoPromoteStudentsForCourseOrSemester({
        courseId,
        studentId,
        promotedBy: `${session.user?.name || session.user?.email || "Admin"} (${userRole})`,
      });
    } catch {
      // Non-blocking auto-promotion
    }

    return NextResponse.json(marksRecord, { status: 200 });
  } catch (error: any) {
    console.error("Save marks error:", error);
    return NextResponse.json({ error: error.message || "Failed to save marks" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role || "";
    const sessionCollegeId = ((session?.user as any)?.collegeId as string | null) ?? null;

    if (!session || !userRole) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!(await checkPermission(userRole, MODULES.BS_MARKS, ACTIONS.DELETE, sessionCollegeId))) {
      return NextResponse.json({ error: "Forbidden: Marks delete permission required" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const courseId = searchParams.get("courseId");
    const studentId = searchParams.get("studentId");

    // 1. Delete by specific Marks record id
    if (id) {
      const existing = await prisma.marks.findUnique({
        where: { id },
        include: { student: true, course: true },
      });
      if (!existing) return NextResponse.json({ error: "Marks record not found" }, { status: 404 });

      if (sessionCollegeId && userRole !== "CHTE_ADMIN" && userRole !== "SUPER_ADMIN") {
        if (existing.student?.collegeId && existing.student.collegeId !== sessionCollegeId) {
          return NextResponse.json({ error: "Forbidden: You cannot delete marks of another college" }, { status: 403 });
        }
      }

      await prisma.marks.delete({ where: { id } });

      await prisma.auditLog.create({
        data: {
          userEmail: session.user?.email,
          userName: session.user?.name,
          action: "DELETE",
          entity: "Marks",
          entityId: id,
          description: `Admin deleted marks record for student ${existing.student?.rollNumber || id} in course ${existing.course?.code || ''}`,
          collegeId: existing.student?.collegeId || sessionCollegeId || null,
        },
      });

      return NextResponse.json({ success: true, message: "Marks deleted successfully" });
    }

    // 2. Delete by studentId and courseId
    if (courseId && studentId) {
      const existing = await prisma.marks.findFirst({
        where: { courseId, studentId },
        include: { student: true, course: true },
      });
      if (!existing) return NextResponse.json({ error: "Marks record not found" }, { status: 404 });

      if (sessionCollegeId && userRole !== "CHTE_ADMIN" && userRole !== "SUPER_ADMIN") {
        if (existing.student?.collegeId && existing.student.collegeId !== sessionCollegeId) {
          return NextResponse.json({ error: "Forbidden: You cannot delete marks of another college" }, { status: 403 });
        }
      }

      await prisma.marks.delete({ where: { id: existing.id } });

      await prisma.auditLog.create({
        data: {
          userEmail: session.user?.email,
          userName: session.user?.name,
          action: "DELETE",
          entity: "Marks",
          entityId: existing.id,
          description: `Admin deleted marks for student ${existing.student?.rollNumber || studentId} in course ${existing.course?.code || courseId}`,
          collegeId: existing.student?.collegeId || sessionCollegeId || null,
        },
      });

      return NextResponse.json({ success: true, message: "Marks deleted successfully" });
    }

    // 3. Delete all marks for a course (Reset Course Results)
    if (courseId) {
      const collegeFilter = (sessionCollegeId && userRole !== "CHTE_ADMIN" && userRole !== "SUPER_ADMIN")
        ? sessionCollegeId
        : undefined;

      const deleteResult = await prisma.marks.deleteMany({
        where: {
          courseId,
          ...(collegeFilter && {
            student: { collegeId: collegeFilter },
          }),
        },
      });

      await prisma.auditLog.create({
        data: {
          userEmail: session.user?.email,
          userName: session.user?.name,
          action: "DELETE",
          entity: "Marks",
          entityId: courseId,
          description: `Admin deleted/reset all (${deleteResult.count}) marks for course ${courseId}`,
          collegeId: sessionCollegeId || null,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Successfully deleted ${deleteResult.count} marks records for course.`,
        deletedCount: deleteResult.count,
      });
    }

    return NextResponse.json({ error: "id, courseId, or (courseId and studentId) required" }, { status: 400 });
  } catch (error: any) {
    console.error("Delete marks error:", error);
    return NextResponse.json({ error: error.message || "Failed to delete marks" }, { status: 500 });
  }
}
