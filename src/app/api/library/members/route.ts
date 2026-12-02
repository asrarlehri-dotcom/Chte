import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIONS, MODULES } from "@/lib/permissions";
import { resolveCampusServiceAccess } from "@/lib/campus-services-auth";
import { syncApprovedAdmissionsToStudents } from "@/lib/attendance-sync";

export async function POST(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_LIBRARY,
      ACTIONS.ADD
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }
    const { collegeId } = access;
    const body = (await request.json()) as {
      action?: "SYNC_ALL" | "ENROLL_ONE";
      memberType?: "STUDENT" | "FACULTY";
      studentId?: string;
      facultyId?: string;
      maxBooksAllowed?: number;
      borrowDaysLimit?: number;
    };

    // Load college library policy defaults
    const policyKey = collegeId ? `${collegeId}:LIBRARY_POLICY` : "LIBRARY_POLICY";
    const cfgRec = await prisma.systemSetting.findUnique({ where: { key: policyKey } });
    let studentMax = 3;
    let studentDays = 14;
    let facultyMax = 5;
    let facultyDays = 30;
    if (cfgRec?.value) {
      try {
        const parsed = JSON.parse(cfgRec.value) as Record<string, number>;
        studentMax = Number(parsed.studentMaxBooks) || 3;
        studentDays = Number(parsed.studentBorrowDays) || 14;
        facultyMax = Number(parsed.facultyMaxBooks) || 5;
        facultyDays = Number(parsed.facultyBorrowDays) || 30;
      } catch {}
    }

    if (body.action === "SYNC_ALL") {
      await syncApprovedAdmissionsToStudents(collegeId);

      const [students, faculties, existingMembers] = await Promise.all([
        prisma.student.findMany({
          where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
          select: { id: true, rollNumber: true, collegeId: true },
        }),
        prisma.faculty.findMany({
          where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
          select: { id: true, collegeId: true },
        }),
        prisma.libraryMember.findMany({
          where: collegeId ? { collegeId } : undefined,
          select: { id: true, studentId: true, facultyId: true, cardNumber: true },
        }),
      ]);

      const enrolledStudentIds = new Set(
        existingMembers.map((m) => m.studentId).filter(Boolean)
      );
      const enrolledFacultyIds = new Set(
        existingMembers.map((m) => m.facultyId).filter(Boolean)
      );
      const usedCards = new Set(existingMembers.map((m) => m.cardNumber));

      let seq = existingMembers.length + 1;
      const nextValid = new Date();
      nextValid.setFullYear(nextValid.getFullYear() + 1);

      let syncedStudents = 0;
      let syncedFaculty = 0;

      for (const st of students) {
        if (enrolledStudentIds.has(st.id)) continue;
        let cardNo = `LIB-S-${st.rollNumber || seq}`.replace(/\s+/g, "").toUpperCase();
        while (usedCards.has(cardNo)) {
          seq++;
          cardNo = `LIB-S-${String(seq).padStart(5, "0")}`;
        }
        usedCards.add(cardNo);
        await prisma.libraryMember.create({
          data: {
            cardNumber: cardNo,
            memberType: "STUDENT",
            studentId: st.id,
            maxBooksAllowed: studentMax,
            borrowDaysLimit: studentDays,
            status: "ACTIVE",
            validUntil: nextValid,
            collegeId: st.collegeId || collegeId,
          },
        });
        syncedStudents++;
      }

      for (const fac of faculties) {
        if (enrolledFacultyIds.has(fac.id)) continue;
        let cardNo = `LIB-F-${String(seq).padStart(4, "0")}`;
        while (usedCards.has(cardNo)) {
          seq++;
          cardNo = `LIB-F-${String(seq).padStart(4, "0")}`;
        }
        usedCards.add(cardNo);
        await prisma.libraryMember.create({
          data: {
            cardNumber: cardNo,
            memberType: "FACULTY",
            facultyId: fac.id,
            maxBooksAllowed: facultyMax,
            borrowDaysLimit: facultyDays,
            status: "ACTIVE",
            validUntil: nextValid,
            collegeId: fac.collegeId || collegeId,
          },
        });
        syncedFaculty++;
      }

      return NextResponse.json({
        success: true,
        syncedStudents,
        syncedFaculty,
      });
    }

    // Single enroll
    const isFaculty = body.memberType === "FACULTY" || Boolean(body.facultyId);
    const targetId = isFaculty ? body.facultyId : body.studentId;
    if (!targetId) {
      return NextResponse.json({ error: "studentId or facultyId is required" }, { status: 400 });
    }

    const existing = await prisma.libraryMember.findFirst({
      where: isFaculty
        ? { facultyId: targetId, isActive: true }
        : { studentId: targetId, isActive: true },
    });
    if (existing) {
      return NextResponse.json({ error: "Member is already enrolled in Library." }, { status: 400 });
    }

    const count = await prisma.libraryMember.count({
      where: collegeId ? { collegeId } : undefined,
    });
    const cardNumber = isFaculty
      ? `LIB-F-${String(count + 1).padStart(4, "0")}`
      : `LIB-S-${String(count + 1).padStart(5, "0")}`;

    const validUntil = new Date();
    validUntil.setFullYear(validUntil.getFullYear() + 1);

    const created = await prisma.libraryMember.create({
      data: {
        cardNumber,
        memberType: isFaculty ? "FACULTY" : "STUDENT",
        studentId: isFaculty ? null : targetId,
        facultyId: isFaculty ? targetId : null,
        maxBooksAllowed: body.maxBooksAllowed || (isFaculty ? facultyMax : studentMax),
        borrowDaysLimit: body.borrowDaysLimit || (isFaculty ? facultyDays : studentDays),
        status: "ACTIVE",
        validUntil,
        collegeId,
      },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("POST /api/library/members error:", error);
    return NextResponse.json({ error: "Failed to enroll library member(s)" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_LIBRARY,
      ACTIONS.EDIT
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }

    const body = (await request.json()) as {
      id: string;
      status?: "ACTIVE" | "SUSPENDED" | "CLEARED";
      maxBooksAllowed?: number;
      borrowDaysLimit?: number;
      remarks?: string;
    };

    if (!body.id) {
      return NextResponse.json({ error: "Member id required" }, { status: 400 });
    }

    if (body.status === "CLEARED") {
      const openLoans = await prisma.libraryIssue.count({
        where: { memberId: body.id, isActive: true, status: { in: ["ISSUED", "OVERDUE"] } },
      });
      const unpaidFines = await prisma.libraryIssue.count({
        where: {
          memberId: body.id,
          isActive: true,
          fineAmount: { gt: 0 },
          finePaid: false,
          fineWaived: false,
        },
      });
      if (openLoans > 0 || unpaidFines > 0) {
        return NextResponse.json(
          {
            error: `Cannot issue Clearance: Member has ${openLoans} unreturned book(s) and ${unpaidFines} unpaid fine(s).`,
          },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.libraryMember.update({
      where: { id: body.id },
      data: {
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.maxBooksAllowed !== undefined
          ? { maxBooksAllowed: Math.max(1, Number(body.maxBooksAllowed)) }
          : {}),
        ...(body.borrowDaysLimit !== undefined
          ? { borrowDaysLimit: Math.max(1, Number(body.borrowDaysLimit)) }
          : {}),
        ...(body.remarks !== undefined ? { remarks: body.remarks } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PATCH /api/library/members error:", error);
    return NextResponse.json({ error: "Failed to update library member" }, { status: 500 });
  }
}
