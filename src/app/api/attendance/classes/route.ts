import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  SessionUserContext,
  buildClassWiseAttendanceCatalog,
  getFacultyForSessionUser,
  isAdminRole,
  isFacultyOnlyRole,
} from "@/lib/attendance-class-auth";

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserContext;
    const isCentral = user.role === "CHTE_ADMIN" || user.role === "SUPER_ADMIN";
    const { searchParams } = new URL(request.url);
    const levelParam = searchParams.get("educationLevel");
    const educationLevel: "BS" | "INTERMEDIATE" | "ALL" =
      levelParam === "BS" || levelParam === "INTERMEDIATE" ? levelParam : "ALL";
    const collegeId =
      searchParams.get("collegeId") || (!isCentral ? user.collegeId || null : null);

    const facultyOnly = isFacultyOnlyRole(user.role);
    const currentFaculty = await getFacultyForSessionUser(user);

    if (facultyOnly && !currentFaculty) {
      return NextResponse.json({
        isFacultyUser: true,
        isAdmin: false,
        currentFaculty: null,
        classes: [],
        facultyDirectory: [],
      });
    }

    const catalog = await buildClassWiseAttendanceCatalog({
      collegeId,
      educationLevel,
      onlyFacultyId: facultyOnly ? currentFaculty?.id || null : null,
    });

    return NextResponse.json({
      isFacultyUser: facultyOnly,
      isAdmin: isAdminRole(user.role),
      currentFaculty,
      classes: catalog.classes,
      facultyDirectory: facultyOnly ? [] : catalog.facultyDirectory,
    });
  } catch (error) {
    console.error("GET /api/attendance/classes error:", error);
    return NextResponse.json({ error: "Failed to load class schedule roster" }, { status: 500 });
  }
}

/**
 * Allows Admins/Controllers/Principals to assign or update the Concerned Faculty
 * on a Course (BS) or Subject (Intermediate) directly from the Class Attendance Register.
 */
export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserContext;
    const { checkPermission, MODULES, ACTIONS } = await import("@/lib/permissions");
    const canReassign =
      user.role &&
      ((await checkPermission(user.role, MODULES.BS_COURSES, ACTIONS.EDIT, user.collegeId ?? null)) ||
        (await checkPermission(user.role, MODULES.BS_ATTENDANCE, ACTIONS.APPROVE, user.collegeId ?? null)) ||
        isAdminRole(user.role));
    if (!canReassign) {
      return NextResponse.json(
        { error: "You do not have permission to reassign class faculty." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      courseId?: string;
      subjectId?: string;
      facultyId?: string | null;
      collegeId?: string | null;
    };

    if (!body.courseId && !body.subjectId) {
      return NextResponse.json({ error: "courseId or subjectId is required" }, { status: 400 });
    }

    const cleanFacultyId = body.facultyId && body.facultyId !== "UNASSIGNED" ? body.facultyId : null;

    if (cleanFacultyId) {
      const fac = await prisma.faculty.findUnique({ where: { id: cleanFacultyId } });
      if (!fac || !fac.isActive) {
        return NextResponse.json({ error: "Selected faculty member not found" }, { status: 404 });
      }
    }

    if (body.courseId) {
      await prisma.course.update({
        where: { id: body.courseId },
        data: { facultyId: cleanFacultyId },
      });
    } else if (body.subjectId) {
      const key = `INTER_SUBJECT_FACULTY_${body.subjectId}`;
      if (cleanFacultyId) {
        await prisma.systemSetting.upsert({
          where: { key },
          update: { value: cleanFacultyId, collegeId: body.collegeId || user.collegeId || null },
          create: { key, value: cleanFacultyId, collegeId: body.collegeId || user.collegeId || null },
        });
      } else {
        await prisma.systemSetting.deleteMany({ where: { key } });
      }
    }

    return NextResponse.json({ success: true, facultyId: cleanFacultyId });
  } catch (error) {
    console.error("PATCH /api/attendance/classes error:", error);
    return NextResponse.json({ error: "Failed to assign concerned faculty" }, { status: 500 });
  }
}
