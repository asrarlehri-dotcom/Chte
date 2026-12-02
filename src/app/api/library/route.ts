import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIONS, MODULES } from "@/lib/permissions";
import { resolveCampusServiceAccess } from "@/lib/campus-services-auth";

export interface LibraryPolicyConfig {
  studentMaxBooks: number;
  studentBorrowDays: number;
  facultyMaxBooks: number;
  facultyBorrowDays: number;
  dailyFineRate: number;
  lostBookMultiplier: number;
}

const DEFAULT_LIBRARY_CONFIG: LibraryPolicyConfig = {
  studentMaxBooks: 3,
  studentBorrowDays: 14,
  facultyMaxBooks: 5,
  facultyBorrowDays: 30,
  dailyFineRate: 20,
  lostBookMultiplier: 1,
};

async function getLibraryConfig(collegeId: string | null): Promise<LibraryPolicyConfig> {
  const key = collegeId ? `${collegeId}:LIBRARY_POLICY` : "LIBRARY_POLICY";
  const rec = await prisma.systemSetting.findUnique({ where: { key } });
  if (!rec?.value) return { ...DEFAULT_LIBRARY_CONFIG };
  try {
    const parsed = JSON.parse(rec.value) as Partial<LibraryPolicyConfig>;
    return {
      studentMaxBooks: Number(parsed.studentMaxBooks) > 0 ? Number(parsed.studentMaxBooks) : 3,
      studentBorrowDays: Number(parsed.studentBorrowDays) > 0 ? Number(parsed.studentBorrowDays) : 14,
      facultyMaxBooks: Number(parsed.facultyMaxBooks) > 0 ? Number(parsed.facultyMaxBooks) : 5,
      facultyBorrowDays: Number(parsed.facultyBorrowDays) > 0 ? Number(parsed.facultyBorrowDays) : 30,
      dailyFineRate: Number(parsed.dailyFineRate) >= 0 ? Number(parsed.dailyFineRate) : 20,
      lostBookMultiplier:
        Number(parsed.lostBookMultiplier) >= 1 ? Number(parsed.lostBookMultiplier) : 1,
    };
  } catch {
    return { ...DEFAULT_LIBRARY_CONFIG };
  }
}

export async function GET(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_LIBRARY,
      ACTIONS.VIEW
    );
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status || 401 });
    }
    const { collegeId, canManage } = access;

    const [books, members, rawIssues, departments, config] = await Promise.all([
      prisma.libraryBook.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          department: { select: { id: true, name: true, code: true } },
          _count: { select: { issues: { where: { isActive: true, status: { in: ["ISSUED", "OVERDUE"] } } } } },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.libraryMember.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          student: {
            include: {
              user: { select: { name: true, email: true } },
              program: { select: { id: true, name: true, code: true } },
            },
          },
          faculty: {
            include: {
              user: { select: { name: true, email: true } },
              department: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.libraryIssue.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          book: { select: { id: true, accessionNo: true, title: true, author: true, price: true, rackNo: true } },
          member: {
            include: {
              student: {
                select: {
                  id: true,
                  rollNumber: true,
                  user: { select: { name: true } },
                  program: { select: { name: true } },
                },
              },
              faculty: {
                select: {
                  id: true,
                  designation: true,
                  user: { select: { name: true } },
                  department: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.department.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
      getLibraryConfig(collegeId),
    ]);

    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const issues = rawIssues.map((iss) => {
      const isOpen = iss.status === "ISSUED" || iss.status === "OVERDUE";
      const dueEndMs = new Date(iss.dueDate).setHours(23, 59, 59, 999);
      const calcMs = isOpen ? nowMs : new Date(iss.returnDate || nowMs).getTime();
      const overdueDays = calcMs > dueEndMs ? Math.ceil((calcMs - dueEndMs) / dayMs) : 0;
      const estimatedFine = isOpen ? overdueDays * (iss.dailyFineRate || config.dailyFineRate) : iss.fineAmount;

      return {
        ...iss,
        overdueDays,
        effectiveStatus: isOpen && overdueDays > 0 ? "OVERDUE" : iss.status,
        effectiveFineAmount: iss.status === "RETURNED" || iss.status === "LOST" ? iss.fineAmount : estimatedFine,
      };
    });

    const activeLoanCountByMember = new Map<string, number>();
    const pendingFineByMember = new Map<string, number>();
    for (const iss of issues) {
      if (iss.status === "ISSUED" || iss.status === "OVERDUE") {
        activeLoanCountByMember.set(
          iss.memberId,
          (activeLoanCountByMember.get(iss.memberId) || 0) + 1
        );
      }
      if (!iss.finePaid && !iss.fineWaived && iss.effectiveFineAmount > 0) {
        pendingFineByMember.set(
          iss.memberId,
          (pendingFineByMember.get(iss.memberId) || 0) + iss.effectiveFineAmount
        );
      }
    }

    const enrichedMembers = members.map((m) => ({
      ...m,
      displayName: m.student?.user?.name || m.faculty?.user?.name || "Member",
      identifier:
        m.student?.rollNumber || m.faculty?.designation || m.memberType,
      affiliation:
        m.student?.program?.name || m.faculty?.department?.name || "",
      activeLoans: activeLoanCountByMember.get(m.id) || 0,
      pendingFines: pendingFineByMember.get(m.id) || 0,
    }));

    return NextResponse.json({
      books,
      members: enrichedMembers,
      issues,
      departments,
      config,
      canManage,
      collegeId,
    });
  } catch (error) {
    console.error("GET /api/library error:", error);
    return NextResponse.json({ error: "Failed to load Library records" }, { status: 500 });
  }
}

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
    const { collegeId, user } = access;
    const body = (await request.json()) as Record<string, unknown>;

    // 1. Save Library Rules / Config
    if (body.action === "SAVE_CONFIG") {
      const cfg = (body.config || body) as Partial<LibraryPolicyConfig>;
      const normalized: LibraryPolicyConfig = {
        studentMaxBooks: Math.max(1, Number(cfg.studentMaxBooks) || 3),
        studentBorrowDays: Math.max(1, Number(cfg.studentBorrowDays) || 14),
        facultyMaxBooks: Math.max(1, Number(cfg.facultyMaxBooks) || 5),
        facultyBorrowDays: Math.max(1, Number(cfg.facultyBorrowDays) || 30),
        dailyFineRate: Math.max(0, Number(cfg.dailyFineRate) || 0),
        lostBookMultiplier: Math.max(1, Number(cfg.lostBookMultiplier) || 1),
      };
      const key = collegeId ? `${collegeId}:LIBRARY_POLICY` : "LIBRARY_POLICY";
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: JSON.stringify(normalized), collegeId },
        create: { key, value: JSON.stringify(normalized), collegeId },
      });
      return NextResponse.json({ success: true, config: normalized });
    }

    // 2. Bulk Import Books
    if (body.action === "BULK_IMPORT" && Array.isArray(body.books)) {
      const rows = body.books as Array<Record<string, unknown>>;
      const existingCount = await prisma.libraryBook.count({
        where: collegeId ? { collegeId } : undefined,
      });
      let created = 0;
      let skipped = 0;

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const title = String(r.title || "").trim();
        const author = String(r.author || "").trim() || "Unknown Author";
        if (!title) {
          skipped++;
          continue;
        }
        const acc =
          String(r.accessionNo || "").trim() ||
          `LIB-${new Date().getFullYear()}-${String(existingCount + i + 1).padStart(4, "0")}`;
        const copies = Math.max(1, parseInt(String(r.totalCopies || "1"), 10) || 1);

        try {
          await prisma.libraryBook.create({
            data: {
              accessionNo: acc,
              title,
              author,
              isbn: r.isbn ? String(r.isbn).trim() : null,
              publisher: r.publisher ? String(r.publisher).trim() : null,
              edition: r.edition ? String(r.edition).trim() : null,
              publishYear: r.publishYear ? parseInt(String(r.publishYear), 10) || null : null,
              category: String(r.category || "TEXTBOOK").toUpperCase(),
              subject: r.subject ? String(r.subject).trim() : null,
              language: String(r.language || "English"),
              rackNo: r.rackNo ? String(r.rackNo).trim() : null,
              shelfNo: r.shelfNo ? String(r.shelfNo).trim() : null,
              totalCopies: copies,
              availableCopies: copies,
              price: r.price ? parseFloat(String(r.price)) || 0 : 0,
              condition: "GOOD",
              collegeId,
            },
          });
          created++;
        } catch {
          skipped++;
        }
      }

      return NextResponse.json({ success: true, created, skipped });
    }

    // 3. Create single Book
    const title = String(body.title || "").trim();
    const author = String(body.author || "").trim();
    if (!title || !author) {
      return NextResponse.json(
        { error: "Book Title and Author are required." },
        { status: 400 }
      );
    }

    let accessionNo = String(body.accessionNo || "").trim();
    if (!accessionNo) {
      const count = await prisma.libraryBook.count({
        where: collegeId ? { collegeId } : undefined,
      });
      accessionNo = `LIB-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;
    }

    const dup = await prisma.libraryBook.findFirst({
      where: { collegeId, accessionNo },
    });
    if (dup) {
      return NextResponse.json(
        { error: `Accession No "${accessionNo}" already exists in this college library.` },
        { status: 400 }
      );
    }

    const totalCopies = Math.max(1, parseInt(String(body.totalCopies || "1"), 10) || 1);
    const book = await prisma.libraryBook.create({
      data: {
        accessionNo,
        title,
        author,
        isbn: body.isbn ? String(body.isbn).trim() : null,
        publisher: body.publisher ? String(body.publisher).trim() : null,
        edition: body.edition ? String(body.edition).trim() : null,
        publishYear: body.publishYear ? parseInt(String(body.publishYear), 10) || null : null,
        category: String(body.category || "TEXTBOOK").toUpperCase(),
        subject: body.subject ? String(body.subject).trim() : null,
        language: String(body.language || "English"),
        rackNo: body.rackNo ? String(body.rackNo).trim() : null,
        shelfNo: body.shelfNo ? String(body.shelfNo).trim() : null,
        totalCopies,
        availableCopies: totalCopies,
        price: body.price ? parseFloat(String(body.price)) || 0 : 0,
        condition: String(body.condition || "GOOD"),
        description: body.description ? String(body.description).trim() : null,
        departmentId: body.departmentId ? String(body.departmentId) : null,
        collegeId,
      },
      include: { department: { select: { id: true, name: true, code: true } } },
    });

    await prisma.auditLog.create({
      data: {
        userEmail: user?.email || null,
        userName: user?.name || null,
        action: "CREATE",
        entity: "LibraryBook",
        entityId: book.id,
        description: `Book "${book.title}" (${book.accessionNo}) added with ${book.totalCopies} cop(y/ies)`,
        collegeId,
      },
    });

    return NextResponse.json(book, { status: 201 });
  } catch (error) {
    console.error("POST /api/library error:", error);
    return NextResponse.json({ error: "Failed to add library book" }, { status: 500 });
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
    const { collegeId } = access;
    const body = (await request.json()) as Record<string, unknown>;
    const id = String(body.id || "");
    if (!id) {
      return NextResponse.json({ error: "Book id is required" }, { status: 400 });
    }

    const existing = await prisma.libraryBook.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }
    if (collegeId && existing.collegeId && existing.collegeId !== collegeId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const issuedOut = Math.max(0, existing.totalCopies - existing.availableCopies);
    const nextTotal =
      body.totalCopies !== undefined
        ? Math.max(issuedOut, parseInt(String(body.totalCopies), 10) || existing.totalCopies)
        : existing.totalCopies;
    const nextAvailable = Math.max(0, nextTotal - issuedOut);

    const updated = await prisma.libraryBook.update({
      where: { id },
      data: {
        ...(body.accessionNo !== undefined ? { accessionNo: String(body.accessionNo).trim() } : {}),
        ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
        ...(body.author !== undefined ? { author: String(body.author).trim() } : {}),
        ...(body.isbn !== undefined ? { isbn: body.isbn ? String(body.isbn).trim() : null } : {}),
        ...(body.publisher !== undefined ? { publisher: body.publisher ? String(body.publisher).trim() : null } : {}),
        ...(body.edition !== undefined ? { edition: body.edition ? String(body.edition).trim() : null } : {}),
        ...(body.publishYear !== undefined
          ? { publishYear: body.publishYear ? parseInt(String(body.publishYear), 10) || null : null }
          : {}),
        ...(body.category !== undefined ? { category: String(body.category).toUpperCase() } : {}),
        ...(body.subject !== undefined ? { subject: body.subject ? String(body.subject).trim() : null } : {}),
        ...(body.language !== undefined ? { language: String(body.language || "English") } : {}),
        ...(body.rackNo !== undefined ? { rackNo: body.rackNo ? String(body.rackNo).trim() : null } : {}),
        ...(body.shelfNo !== undefined ? { shelfNo: body.shelfNo ? String(body.shelfNo).trim() : null } : {}),
        ...(body.price !== undefined ? { price: parseFloat(String(body.price)) || 0 } : {}),
        ...(body.condition !== undefined ? { condition: String(body.condition) } : {}),
        ...(body.description !== undefined ? { description: body.description ? String(body.description).trim() : null } : {}),
        ...(body.departmentId !== undefined ? { departmentId: body.departmentId ? String(body.departmentId) : null } : {}),
        totalCopies: nextTotal,
        availableCopies: nextAvailable,
      },
      include: { department: { select: { id: true, name: true, code: true } } },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PATCH /api/library error:", error);
    return NextResponse.json({ error: "Failed to update book" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_LIBRARY,
      ACTIONS.DELETE
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Book id required" }, { status: 400 });
    }

    const activeLoans = await prisma.libraryIssue.count({
      where: { bookId: id, isActive: true, status: { in: ["ISSUED", "OVERDUE"] } },
    });
    if (activeLoans > 0) {
      return NextResponse.json(
        { error: `Cannot delete book while ${activeLoans} copy/copies are issued out.` },
        { status: 400 }
      );
    }

    await prisma.libraryBook.update({ where: { id }, data: { isActive: false } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/library error:", error);
    return NextResponse.json({ error: "Failed to delete book" }, { status: 500 });
  }
}
