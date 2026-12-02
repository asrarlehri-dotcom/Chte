import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkPermission, MODULES, ACTIONS } from "@/lib/permissions";

function parseCreditHoursHelper(input: any, theoryInput?: any, labInput?: any, courseType?: string) {
  const str = String(input || "").trim();
  const match = str.match(/^(\d+)\s*\(\s*(\d+)\s*[\-\/]\s*(\d+)\s*\)$/);
  if (match) {
    const total = parseInt(match[1]);
    const theory = parseInt(match[2]);
    const lab = parseInt(match[3]);
    return {
      total,
      theory,
      lab,
      format: `${total}(${theory}-${lab})`
    };
  }

  const total = parseInt(str) || 3;
  let theory = theoryInput !== undefined && theoryInput !== null && theoryInput !== "" ? parseInt(String(theoryInput)) : NaN;
  let lab = labInput !== undefined && labInput !== null && labInput !== "" ? parseInt(String(labInput)) : NaN;

  if (isNaN(theory) || isNaN(lab)) {
    if (courseType === "CAPSTONE_THESIS" || total === 6) {
      theory = 3;
      lab = 3;
    } else if (courseType === "LAB_PRACTICAL" || courseType === "PRACTICAL") {
      lab = 1;
      theory = Math.max(0, total - lab);
    } else {
      lab = 0;
      theory = total;
    }
  }

  return {
    total,
    theory,
    lab,
    format: `${total}(${theory}-${lab})`
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const programId = searchParams.get("programId") || undefined;
    const semester = searchParams.get("semester");
    const session_year = searchParams.get("session") || undefined;
    const departmentId = searchParams.get("departmentId") || undefined;

    const courses = await prisma.course.findMany({
      where: {
        ...(programId && { programId }),
        ...(semester && { semester: parseInt(semester) }),
        ...(session_year && { session: session_year }),
        ...(departmentId && { departmentId }),
      },
      include: { program: true, department: true, faculty: { include: { user: true } } },
      orderBy: [{ semester: "asc" }, { title: "asc" }],
    });
    return NextResponse.json(courses);
  } catch {
    return NextResponse.json({ error: "Failed to fetch courses" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const sessionRole = (session?.user as any)?.role as string | undefined;
    const sessionCollegeId = ((session?.user as any)?.collegeId as string | null) ?? null;

    if (!session || !sessionRole)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!(await checkPermission(sessionRole, MODULES.BS_COURSES, ACTIONS.ADD, sessionCollegeId)))
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const body = await req.json();
    const { title, code, creditHours, creditHoursFormat, theoryHours, labHours, courseType, session: sess, semester, programId, departmentId, facultyId } = body;

    if (!title || !code || !creditHours || !semester || !programId)
      return NextResponse.json({ error: "Required fields missing" }, { status: 400 });

    const parsedCredits = parseCreditHoursHelper(creditHoursFormat || creditHours, theoryHours, labHours, courseType);

    const course = await prisma.course.create({
      data: {
        title,
        code,
        creditHours: parsedCredits.total,
        creditHoursFormat: parsedCredits.format,
        theoryHours: parsedCredits.theory,
        labHours: parsedCredits.lab,
        courseType: courseType || (parsedCredits.lab > 0 ? "LAB_PRACTICAL" : "THEORY"),
        session: sess || "2026",
        semester: parseInt(semester),
        programId,
        departmentId: departmentId || null,
        facultyId: facultyId || null,
      },
      include: { program: true, faculty: { include: { user: true } } },
    });

    await prisma.auditLog.create({
      data: {
        userEmail: session.user?.email,
        userName: session.user?.name,
        action: "CREATE",
        entity: "Course",
        entityId: course.id,
        description: `Course "${title}" (${code}) created with ${parsedCredits.format} credits for Semester ${semester}`,
        collegeId: sessionCollegeId || null,
      },
    });

    return NextResponse.json(course, { status: 201 });
  } catch (error: any) {
    console.error("Course create error:", error);
    return NextResponse.json({ error: "Failed to create course" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const sessionRole = (session?.user as any)?.role as string | undefined;
    const sessionCollegeId = ((session?.user as any)?.collegeId as string | null) ?? null;

    if (!session || !sessionRole)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!(await checkPermission(sessionRole, MODULES.BS_COURSES, ACTIONS.DELETE, sessionCollegeId)))
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { searchParams } = new URL(req.url);
    const programId = searchParams.get("programId") || undefined;
    const session_year = searchParams.get("session") || undefined;
    const semester = searchParams.get("semester");
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
    const deleteAll = body.all === true || searchParams.get("all") === "true";

    const whereClause: any = {
      ...(ids.length > 0 ? { id: { in: ids } } : {}),
      ...(programId ? { programId } : {}),
      ...(session_year ? { session: session_year } : {}),
      ...(semester ? { semester: parseInt(semester) } : {}),
    };

    if (!deleteAll && ids.length === 0 && !programId) {
      return NextResponse.json({ error: "Please specify programId, ids, or all: true to delete courses." }, { status: 400 });
    }

    const deleteResult = await prisma.course.deleteMany({
      where: whereClause
    });

    await prisma.auditLog.create({
      data: {
        userEmail: session.user?.email,
        userName: session.user?.name,
        action: "DELETE",
        entity: "Course",
        description: `Bulk deleted ${deleteResult.count} courses.`,
        collegeId: sessionCollegeId || null,
      },
    }).catch(() => {});

    return NextResponse.json({ success: true, count: deleteResult.count });
  } catch (error: any) {
    console.error("Bulk delete courses error:", error);
    return NextResponse.json({ error: error?.message || "Failed to delete courses" }, { status: 500 });
  }
}
