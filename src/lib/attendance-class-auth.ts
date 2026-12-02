import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { AttendancePolicyConfig } from "@/lib/attendance-policy";

export const FACULTY_ROLE_SET = new Set(["FACULTY", "BS_FACULTY", "INTER_FACULTY", "TEACHER"]);
export const ADMIN_ROLE_SET = new Set([
  "CHTE_ADMIN",
  "SUPER_ADMIN",
  "COLLEGE_ADMIN",
  "ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "BS_CONTROLLER",
  "BS_COORDINATOR",
  "SUPERINTENDENT",
  "EB_BRANCH",
  "HOD",
]);

export function isFacultyOnlyRole(role?: string | null): boolean {
  if (!role) return false;
  return FACULTY_ROLE_SET.has(role) && !ADMIN_ROLE_SET.has(role);
}

export function isAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return ADMIN_ROLE_SET.has(role);
}

export interface SessionUserContext {
  id?: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  facultyId?: string | null;
  collegeId?: string | null;
}

export interface FacultySummary {
  id: string;
  userId: string;
  name: string;
  email: string;
  designation: string | null;
  departmentName: string | null;
  collegeId: string | null;
}

export interface ClassAttendanceSlot {
  id: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  status: string;
  classSectionId: string | null;
}

export interface ClassAttendanceItem {
  classKey: string;
  educationLevel: "BS" | "INTERMEDIATE";
  programId: string;
  programName: string;
  departmentId: string | null;
  departmentName: string | null;
  session: string;
  semester: number | null;
  courseId: string | null;
  courseTitle: string;
  courseCode: string;
  subjectId: string | null;
  groupId: string | null;
  groupName: string | null;
  facultyId: string | null;
  facultyUserId: string | null;
  facultyName: string | null;
  facultyEmail: string | null;
  facultyDesignation: string | null;
  facultyHasFace: boolean;
  facultyHasFingerprint: boolean;
  facultyWebauthnCredentialId: string | null;
  facultyFingerprintTemplateId: string | null;
  timetableSlots: ClassAttendanceSlot[];
  scheduleLabel: string;
}

export interface FacultyAuthTokenPayload {
  facultyId: string;
  userId: string;
  facultyName: string;
  email: string;
  collegeId: string | null;
  iat: number;
  exp: number;
}

function getAuthSecret(): string {
  return process.env.NEXTAUTH_SECRET || "college_cms_secure_secret_2026";
}

export function signFacultyAuthToken(
  payload: Omit<FacultyAuthTokenPayload, "iat" | "exp">,
  ttlMs = 4 * 60 * 60 * 1000
): { token: string; expiresAt: number } {
  const now = Date.now();
  const fullPayload: FacultyAuthTokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  return {
    token: `${encoded}.${sig}`,
    expiresAt: fullPayload.exp,
  };
}

export function verifyFacultyAuthToken(token?: string | null): FacultyAuthTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) return null;
  const encoded = token.slice(0, dotIndex);
  const sig = token.slice(dotIndex + 1);
  if (!encoded || !sig) return null;

  const expected = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as FacultyAuthTokenPayload;
    if (!parsed.facultyId || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getFacultyForSessionUser(
  user?: SessionUserContext | null
): Promise<FacultySummary | null> {
  if (!user?.id && !user?.facultyId) return null;
  const record = user.facultyId
    ? await prisma.faculty.findUnique({
        where: { id: user.facultyId },
        include: { user: { select: { id: true, name: true, email: true } }, department: true },
      })
    : await prisma.faculty.findUnique({
        where: { userId: user.id! },
        include: { user: { select: { id: true, name: true, email: true } }, department: true },
      });

  if (!record || !record.isActive) return null;
  return {
    id: record.id,
    userId: record.userId,
    name: record.user?.name || "Faculty",
    email: record.user?.email || "",
    designation: record.designation || null,
    departmentName: record.department?.name || null,
    collegeId: record.collegeId || null,
  };
}

export interface ClassConcernedContext {
  courseId: string | null;
  subjectId: string | null;
  timetableId: string | null;
  courseTitle: string | null;
  programId: string | null;
  programName: string | null;
  collegeId: string | null;
  concernedFaculty: FacultySummary | null;
  authorizedFacultyIds: Set<string>;
}

/**
 * Resolves the Concerned Faculty member(s) assigned to a class from Timetable slots,
 * BS Course.facultyId, or Intermediate subject-faculty mapping settings.
 */
export async function resolveClassConcernedContext(params: {
  educationLevel?: string;
  courseId?: string | null;
  subjectId?: string | null;
  timetableId?: string | null;
  facultyId?: string | null;
}): Promise<ClassConcernedContext> {
  const courseId =
    params.courseId && params.courseId !== "DAILY_CLASS" ? params.courseId : null;
  const subjectId = params.subjectId || null;
  const timetableId = params.timetableId || null;
  const preferredFacultyId = params.facultyId || null;

  const authorizedFacultyIds = new Set<string>();
  let concernedFaculty: FacultySummary | null = null;
  let courseTitle: string | null = null;
  let programId: string | null = null;
  let programName: string | null = null;
  let collegeId: string | null = null;

  const mapFaculty = (f: {
    id: string;
    userId: string;
    designation: string | null;
    collegeId: string | null;
    user?: { name: string; email: string } | null;
    department?: { name: string } | null;
  }): FacultySummary => ({
    id: f.id,
    userId: f.userId,
    name: f.user?.name || "Faculty",
    email: f.user?.email || "",
    designation: f.designation || null,
    departmentName: f.department?.name || null,
    collegeId: f.collegeId || null,
  });

  if (timetableId) {
    const tt = await prisma.timetable.findUnique({
      where: { id: timetableId },
      include: {
        course: { select: { id: true, title: true, code: true } },
        program: { select: { id: true, name: true, collegeId: true } },
        faculty: {
          include: {
            user: { select: { name: true, email: true } },
            department: { select: { name: true } },
          },
        },
      },
    });
    if (tt) {
      courseTitle = tt.course ? `${tt.course.title} (${tt.course.code})` : null;
      programId = tt.programId;
      programName = tt.program?.name || null;
      collegeId = tt.collegeId || tt.program?.collegeId || null;
      if (tt.faculty) {
        const mapped = mapFaculty(tt.faculty);
        authorizedFacultyIds.add(mapped.id);
        concernedFaculty = mapped;
      }
    }
  }

  if (courseId) {
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      include: {
        program: { select: { id: true, name: true, collegeId: true } },
        faculty: {
          include: {
            user: { select: { name: true, email: true } },
            department: { select: { name: true } },
          },
        },
        timetables: {
          where: { isActive: true, facultyId: { not: null } },
          include: {
            faculty: {
              include: {
                user: { select: { name: true, email: true } },
                department: { select: { name: true } },
              },
            },
          },
          orderBy: [{ isFinalized: "desc" }, { status: "desc" }, { updatedAt: "desc" }],
        },
      },
    });

    if (course) {
      courseTitle = courseTitle || `${course.title} (${course.code})`;
      programId = programId || course.programId;
      programName = programName || course.program?.name || null;
      collegeId = collegeId || course.program?.collegeId || null;

      if (course.faculty) {
        const mappedCourseFaculty = mapFaculty(course.faculty);
        authorizedFacultyIds.add(mappedCourseFaculty.id);
        if (!concernedFaculty) {
          concernedFaculty = mappedCourseFaculty;
        }
      }

      for (const tt of course.timetables) {
        if (tt.faculty) {
          const mappedTtFaculty = mapFaculty(tt.faculty);
          authorizedFacultyIds.add(mappedTtFaculty.id);
          if (!concernedFaculty || (preferredFacultyId && mappedTtFaculty.id === preferredFacultyId)) {
            concernedFaculty = mappedTtFaculty;
          }
        }
      }
    }
  }

  if (subjectId) {
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId },
      include: { group: { include: { program: true } } },
    });
    if (subject) {
      courseTitle = courseTitle || (subject.code ? `${subject.name} (${subject.code})` : subject.name);
      programId = programId || subject.group?.programId || null;
      programName = programName || subject.group?.program?.name || null;
      collegeId = collegeId || subject.group?.program?.collegeId || null;
    }

    const interMapping = await prisma.systemSetting.findUnique({
      where: { key: `INTER_SUBJECT_FACULTY_${subjectId}` },
    });
    if (interMapping?.value) {
      const fac = await prisma.faculty.findUnique({
        where: { id: interMapping.value },
        include: {
          user: { select: { name: true, email: true } },
          department: { select: { name: true } },
        },
      });
      if (fac) {
        const mapped = mapFaculty(fac);
        authorizedFacultyIds.add(mapped.id);
        if (!concernedFaculty) concernedFaculty = mapped;
      }
    }

    const interTts = await prisma.timetable.findMany({
      where: { isActive: true, subjectId, facultyId: { not: null } },
      include: {
        faculty: {
          include: {
            user: { select: { name: true, email: true } },
            department: { select: { name: true } },
          },
        },
      },
    });
    for (const tt of interTts) {
      if (tt.faculty) {
        const mapped = mapFaculty(tt.faculty);
        authorizedFacultyIds.add(mapped.id);
        if (!concernedFaculty || (preferredFacultyId && mapped.id === preferredFacultyId)) {
          concernedFaculty = mapped;
        }
      }
    }
  }

  return {
    courseId,
    subjectId,
    timetableId,
    courseTitle,
    programId,
    programName,
    collegeId,
    concernedFaculty,
    authorizedFacultyIds,
  };
}

export interface ClassAuthorizationResult {
  allowed: boolean;
  statusCode?: number;
  error?: string;
  requiresFacultyAuth?: boolean;
  concernedFaculty?: FacultySummary | null;
  actingFacultyId: string | null;
  actingUserId: string | null;
  markedByLabel: string;
}

/**
 * Authorizes viewing or marking class-wise student attendance under the Concerned Faculty ID model.
 */
export async function authorizeClassAttendanceAction(params: {
  sessionUser: SessionUserContext;
  classCtx: ClassConcernedContext;
  policy: AttendancePolicyConfig;
  action: "VIEW" | "MARK";
  facultyAuthToken?: string | null;
}): Promise<ClassAuthorizationResult> {
  const { sessionUser, classCtx, policy, action, facultyAuthToken } = params;
  const fallbackName = sessionUser.name || sessionUser.email || "Staff";
  const facultyOnly = isFacultyOnlyRole(sessionUser.role);
  const isClassScoped = Boolean(classCtx.courseId || classCtx.subjectId || classCtx.timetableId);

  if (facultyOnly) {
    const myFaculty = await getFacultyForSessionUser(sessionUser);
    if (!myFaculty) {
      return {
        allowed: false,
        statusCode: 403,
        error: "Faculty profile not linked to your account. Contact Administrator.",
        actingFacultyId: null,
        actingUserId: sessionUser.id || null,
        markedByLabel: fallbackName,
      };
    }

    if (!isClassScoped) {
      return {
        allowed: false,
        statusCode: 403,
        error:
          "Please select one of your assigned classes (Program + Subject). General Daily Register is restricted to Admin.",
        actingFacultyId: myFaculty.id,
        actingUserId: myFaculty.userId,
        markedByLabel: myFaculty.name,
      };
    }

    if (!classCtx.authorizedFacultyIds.has(myFaculty.id)) {
      const assignedName = classCtx.concernedFaculty?.name || "another faculty member";
      return {
        allowed: false,
        statusCode: 403,
        error: `Access denied: "${classCtx.courseTitle || "Selected Class"}" is assigned to ${assignedName}, not your Faculty ID (${myFaculty.name}).`,
        concernedFaculty: classCtx.concernedFaculty,
        actingFacultyId: myFaculty.id,
        actingUserId: myFaculty.userId,
        markedByLabel: myFaculty.name,
      };
    }

    return {
      allowed: true,
      concernedFaculty: classCtx.concernedFaculty || myFaculty,
      actingFacultyId: myFaculty.id,
      actingUserId: myFaculty.userId,
      markedByLabel: `${myFaculty.name} (Faculty ID)`,
    };
  }

  // Non-faculty admin / controller / principal roles
  if (action === "VIEW") {
    return {
      allowed: true,
      concernedFaculty: classCtx.concernedFaculty,
      actingFacultyId: classCtx.concernedFaculty?.id || null,
      actingUserId: sessionUser.id || null,
      markedByLabel: fallbackName,
    };
  }

  // MARK action by Admin/Controller/Principal on a Class-Scoped Register
  if (isClassScoped && policy.requireConcernedFacultyAuth) {
    if (!classCtx.concernedFaculty && classCtx.authorizedFacultyIds.size === 0) {
      return {
        allowed: false,
        statusCode: 403,
        requiresFacultyAuth: true,
        error: `No Concerned Faculty is assigned to "${classCtx.courseTitle || "this class"}" yet. Please assign the concerned teacher first.`,
        concernedFaculty: null,
        actingFacultyId: null,
        actingUserId: sessionUser.id || null,
        markedByLabel: fallbackName,
      };
    }

    // 1. Check verified Faculty HMAC token (password / face / fingerprint verification)
    const verifiedToken = verifyFacultyAuthToken(facultyAuthToken);
    if (verifiedToken) {
      if (classCtx.authorizedFacultyIds.has(verifiedToken.facultyId)) {
        return {
          allowed: true,
          concernedFaculty: classCtx.concernedFaculty,
          actingFacultyId: verifiedToken.facultyId,
          actingUserId: verifiedToken.userId,
          markedByLabel: `${verifiedToken.facultyName} (Verified Faculty ID)`,
        };
      }
      return {
        allowed: false,
        statusCode: 403,
        requiresFacultyAuth: true,
        concernedFaculty: classCtx.concernedFaculty,
        error: `Verified Faculty session belongs to ${verifiedToken.facultyName}, but this class belongs to ${classCtx.concernedFaculty?.name || "the assigned faculty"}.`,
        actingFacultyId: verifiedToken.facultyId,
        actingUserId: verifiedToken.userId,
        markedByLabel: fallbackName,
      };
    }

    // 2. Check if logged-in admin/principal also holds that exact facultyId
    const myFaculty = await getFacultyForSessionUser(sessionUser);
    if (myFaculty && classCtx.authorizedFacultyIds.has(myFaculty.id)) {
      return {
        allowed: true,
        concernedFaculty: classCtx.concernedFaculty || myFaculty,
        actingFacultyId: myFaculty.id,
        actingUserId: myFaculty.userId,
        markedByLabel: `${myFaculty.name} (Faculty ID)`,
      };
    }

    // 3. Admin Override toggle if explicitly permitted by College Attendance Policy
    if (policy.allowAdminClassOverride) {
      return {
        allowed: true,
        concernedFaculty: classCtx.concernedFaculty,
        actingFacultyId: classCtx.concernedFaculty?.id || null,
        actingUserId: sessionUser.id || null,
        markedByLabel: `${fallbackName} (Admin Override • ${classCtx.concernedFaculty?.name || "Unassigned"})`,
      };
    }

    const facName = classCtx.concernedFaculty?.name || "Concerned Faculty";
    return {
      allowed: false,
      statusCode: 403,
      requiresFacultyAuth: true,
      concernedFaculty: classCtx.concernedFaculty,
      error: `Concerned Faculty Verification Required: Verify ${facName}'s Faculty ID (Password, Face, or Fingerprint) to mark attendance for "${classCtx.courseTitle || "this class"}".`,
      actingFacultyId: null,
      actingUserId: sessionUser.id || null,
      markedByLabel: fallbackName,
    };
  }

  return {
    allowed: true,
    concernedFaculty: classCtx.concernedFaculty,
    actingFacultyId: classCtx.concernedFaculty?.id || null,
    actingUserId: sessionUser.id || null,
    markedByLabel: fallbackName,
  };
}

function summarizeSlots(slots: ClassAttendanceSlot[]): string {
  if (slots.length === 0) return "Assigned Course";
  const unique = Array.from(
    new Set(slots.map((s) => `${s.dayOfWeek} ${s.startTime}-${s.endTime}`))
  );
  return unique.slice(0, 3).join(" • ") + (unique.length > 3 ? ` (+${unique.length - 3})` : "");
}

/**
 * Builds the unified class-wise directory (Program + Session + Semester + Subject + Concerned Faculty)
 * combining Timetable schedules, Course allocations, and Intermediate subject mappings.
 */
export async function buildClassWiseAttendanceCatalog(params: {
  collegeId?: string | null;
  educationLevel?: "BS" | "INTERMEDIATE" | "ALL";
  onlyFacultyId?: string | null;
}): Promise<{
  classes: ClassAttendanceItem[];
  facultyDirectory: Array<{
    id: string;
    name: string;
    email: string;
    designation: string | null;
    departmentName: string | null;
  }>;
}> {
  const { collegeId, educationLevel = "ALL", onlyFacultyId = null } = params;

  const [facultyRows, staffBioProfiles] = await Promise.all([
    prisma.faculty.findMany({
      where: {
        isActive: true,
        ...(collegeId ? { collegeId } : {}),
        OR: [{ educationLevel: null }, { educationLevel: { not: "NON_TEACHING" } }],
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        department: { select: { name: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
    prisma.biometricProfile.findMany({
      where: {
        isActive: true,
        subjectType: "STAFF",
        ...(collegeId ? { collegeId } : {}),
      },
    }),
  ]);

  const bioMap = new Map(staffBioProfiles.map((b) => [b.subjectId, b]));
  const facultyDirectory = facultyRows.map((f) => ({
    id: f.id,
    name: f.user?.name || "Faculty",
    email: f.user?.email || "",
    designation: f.designation || null,
    departmentName: f.department?.name || null,
  }));

  const facultyById = new Map(facultyRows.map((f) => [f.id, f]));
  const classes: ClassAttendanceItem[] = [];

  const attachFacultyMeta = (facId: string | null) => {
    const fac = facId ? facultyById.get(facId) : undefined;
    const bio = facId ? bioMap.get(facId) : undefined;
    let hasFace = false;
    if (bio?.faceDescriptorJson) {
      try {
        const parsed = JSON.parse(bio.faceDescriptorJson);
        hasFace = Array.isArray(parsed) && parsed.length > 0;
      } catch {}
    }
    return {
      facultyId: fac?.id || null,
      facultyUserId: fac?.userId || null,
      facultyName: fac?.user?.name || null,
      facultyEmail: fac?.user?.email || null,
      facultyDesignation: fac?.designation || null,
      facultyHasFace: hasFace,
      facultyHasFingerprint: Boolean(bio?.webauthnCredentialId || bio?.fingerprintTemplateId),
      facultyWebauthnCredentialId: bio?.webauthnCredentialId || null,
      facultyFingerprintTemplateId: bio?.fingerprintTemplateId || null,
    };
  };

  // ── BS CLASSES (Timetable Slots + Course Allocations) ──────────────────────
  if (educationLevel === "ALL" || educationLevel === "BS") {
    const [courses, bsTimetables] = await Promise.all([
      prisma.course.findMany({
        where: {
          isActive: true,
          program: {
            isActive: true,
            educationLevel: "BS",
            ...(collegeId ? { collegeId } : {}),
          },
        },
        include: {
          program: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
        },
        orderBy: [{ semester: "asc" }, { title: "asc" }],
      }),
      prisma.timetable.findMany({
        where: {
          isActive: true,
          ...(collegeId ? { collegeId } : {}),
          courseId: { not: null },
        },
        include: {
          course: { select: { id: true, title: true, code: true, session: true, semester: true, facultyId: true } },
          program: { select: { id: true, name: true, educationLevel: true } },
          department: { select: { id: true, name: true } },
        },
        orderBy: [{ session: "desc" }, { dayOfWeek: "asc" }, { startTime: "asc" }],
      }),
    ]);

    const groupedBsMap = new Map<
      string,
      {
        courseId: string;
        programId: string;
        programName: string;
        departmentId: string | null;
        departmentName: string | null;
        session: string;
        semester: number;
        courseTitle: string;
        courseCode: string;
        facultyId: string | null;
        slots: ClassAttendanceSlot[];
      }
    >();

    for (const tt of bsTimetables) {
      if (!tt.course || !tt.program) continue;
      if (tt.program.educationLevel !== "BS") continue;
      const resolvedFacId = tt.facultyId || tt.course.facultyId || null;
      const key = `${tt.course.id}::${resolvedFacId || "UNASSIGNED"}`;
      const existing = groupedBsMap.get(key);
      const slotItem: ClassAttendanceSlot = {
        id: tt.id,
        dayOfWeek: tt.dayOfWeek,
        startTime: tt.startTime,
        endTime: tt.endTime,
        status: tt.status,
        classSectionId: tt.classSectionId || null,
      };
      if (existing) {
        existing.slots.push(slotItem);
      } else {
        groupedBsMap.set(key, {
          courseId: tt.course.id,
          programId: tt.program.id,
          programName: tt.program.name,
          departmentId: tt.departmentId || null,
          departmentName: tt.department?.name || null,
          session: tt.session || tt.course.session,
          semester: tt.semester || tt.course.semester,
          courseTitle: tt.course.title,
          courseCode: tt.course.code,
          facultyId: resolvedFacId,
          slots: [slotItem],
        });
      }
    }

    const coveredCourseWithFaculty = new Set<string>();
    const coveredCourseIds = new Set<string>();

    for (const [key, item] of groupedBsMap.entries()) {
      coveredCourseIds.add(item.courseId);
      if (item.facultyId) coveredCourseWithFaculty.add(`${item.courseId}::${item.facultyId}`);
      if (onlyFacultyId && item.facultyId !== onlyFacultyId) continue;

      classes.push({
        classKey: key,
        educationLevel: "BS",
        programId: item.programId,
        programName: item.programName,
        departmentId: item.departmentId,
        departmentName: item.departmentName,
        session: item.session,
        semester: item.semester,
        courseId: item.courseId,
        courseTitle: item.courseTitle,
        courseCode: item.courseCode,
        subjectId: null,
        groupId: null,
        groupName: null,
        ...attachFacultyMeta(item.facultyId),
        timetableSlots: item.slots,
        scheduleLabel: summarizeSlots(item.slots),
      });
    }

    // Add Courses directly assigned to faculty (or unassigned for Admin) that aren't already listed above
    for (const c of courses) {
      if (!c.program) continue;
      if (c.facultyId) {
        const pairKey = `${c.id}::${c.facultyId}`;
        if (coveredCourseWithFaculty.has(pairKey)) continue;
        if (onlyFacultyId && c.facultyId !== onlyFacultyId) continue;
        classes.push({
          classKey: pairKey,
          educationLevel: "BS",
          programId: c.program.id,
          programName: c.program.name,
          departmentId: c.department?.id || null,
          departmentName: c.department?.name || null,
          session: c.session,
          semester: c.semester,
          courseId: c.id,
          courseTitle: c.title,
          courseCode: c.code,
          subjectId: null,
          groupId: null,
          groupName: null,
          ...attachFacultyMeta(c.facultyId),
          timetableSlots: [],
          scheduleLabel: "Course Allocation",
        });
      } else if (!coveredCourseIds.has(c.id) && !onlyFacultyId) {
        classes.push({
          classKey: `${c.id}::UNASSIGNED`,
          educationLevel: "BS",
          programId: c.program.id,
          programName: c.program.name,
          departmentId: c.department?.id || null,
          departmentName: c.department?.name || null,
          session: c.session,
          semester: c.semester,
          courseId: c.id,
          courseTitle: c.title,
          courseCode: c.code,
          subjectId: null,
          groupId: null,
          groupName: null,
          ...attachFacultyMeta(null),
          timetableSlots: [],
          scheduleLabel: "Unassigned Faculty",
        });
      }
    }
  }

  // ── INTERMEDIATE SUBJECT CLASSES ──────────────────────────────────────────
  if (educationLevel === "ALL" || educationLevel === "INTERMEDIATE") {
    const [interSubjects, interTimetables, interMappings] = await Promise.all([
      prisma.subject.findMany({
        where: {
          isActive: true,
          group: {
            isActive: true,
            program: {
              isActive: true,
              educationLevel: "INTERMEDIATE",
              ...(collegeId ? { collegeId } : {}),
            },
          },
        },
        include: {
          group: {
            include: {
              program: {
                include: { department: { select: { id: true, name: true } } },
              },
            },
          },
        },
        orderBy: { name: "asc" },
      }),
      prisma.timetable.findMany({
        where: {
          isActive: true,
          educationLevel: "INTERMEDIATE",
          ...(collegeId ? { collegeId } : {}),
        },
        orderBy: [{ session: "desc" }, { dayOfWeek: "asc" }, { startTime: "asc" }],
      }),
      prisma.systemSetting.findMany({
        where: { key: { startsWith: "INTER_SUBJECT_FACULTY_" } },
      }),
    ]);

    const interFacSettingMap = new Map<string, string>();
    for (const s of interMappings) {
      interFacSettingMap.set(s.key.replace("INTER_SUBJECT_FACULTY_", ""), s.value);
    }

    const slotsBySubject = new Map<string, { facultyId: string | null; session: string; slots: ClassAttendanceSlot[] }>();
    for (const tt of interTimetables) {
      if (!tt.subjectId) continue;
      const key = `${tt.subjectId}::${tt.facultyId || interFacSettingMap.get(tt.subjectId) || "UNASSIGNED"}`;
      const existing = slotsBySubject.get(key);
      const slotItem: ClassAttendanceSlot = {
        id: tt.id,
        dayOfWeek: tt.dayOfWeek,
        startTime: tt.startTime,
        endTime: tt.endTime,
        status: tt.status,
        classSectionId: tt.classSectionId || null,
      };
      if (existing) {
        existing.slots.push(slotItem);
      } else {
        slotsBySubject.set(key, {
          facultyId: tt.facultyId || interFacSettingMap.get(tt.subjectId) || null,
          session: tt.session,
          slots: [slotItem],
        });
      }
    }

    for (const subj of interSubjects) {
      const grp = subj.group;
      const prog = grp?.program;
      if (!grp || !prog) continue;

      const matchingSlotEntries = Array.from(slotsBySubject.entries()).filter(([k]) =>
        k.startsWith(`${subj.id}::`)
      );

      if (matchingSlotEntries.length > 0) {
        for (const [key, entry] of matchingSlotEntries) {
          if (onlyFacultyId && entry.facultyId !== onlyFacultyId) continue;
          classes.push({
            classKey: `INTER::${key}`,
            educationLevel: "INTERMEDIATE",
            programId: prog.id,
            programName: prog.name,
            departmentId: prog.departmentId || null,
            departmentName: prog.department?.name || null,
            session: entry.session,
            semester: null,
            courseId: null,
            courseTitle: subj.name,
            courseCode: subj.code || grp.name,
            subjectId: subj.id,
            groupId: grp.id,
            groupName: grp.name,
            ...attachFacultyMeta(entry.facultyId),
            timetableSlots: entry.slots,
            scheduleLabel: summarizeSlots(entry.slots),
          });
        }
      } else {
        const mappedFacId = interFacSettingMap.get(subj.id) || null;
        if (onlyFacultyId && mappedFacId !== onlyFacultyId) continue;
        if (!onlyFacultyId || mappedFacId === onlyFacultyId) {
          classes.push({
            classKey: `INTER::${subj.id}::${mappedFacId || "UNASSIGNED"}`,
            educationLevel: "INTERMEDIATE",
            programId: prog.id,
            programName: prog.name,
            departmentId: prog.departmentId || null,
            departmentName: prog.department?.name || null,
            session: "ALL",
            semester: null,
            courseId: null,
            courseTitle: subj.name,
            courseCode: subj.code || grp.name,
            subjectId: subj.id,
            groupId: grp.id,
            groupName: grp.name,
            ...attachFacultyMeta(mappedFacId),
            timetableSlots: [],
            scheduleLabel: mappedFacId ? "Subject Allocation" : "Unassigned Faculty",
          });
        }
      }
    }
  }

  classes.sort((a, b) => {
    const pCmp = a.programName.localeCompare(b.programName);
    if (pCmp !== 0) return pCmp;
    const sDiff = (a.semester ?? 0) - (b.semester ?? 0);
    if (sDiff !== 0) return sDiff;
    return a.courseTitle.localeCompare(b.courseTitle);
  });

  return { classes, facultyDirectory };
}
