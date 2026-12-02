import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIONS, MODULES } from "@/lib/permissions";
import {
  generateNextFeeChallanNumber,
  resolveCampusServiceAccess,
} from "@/lib/campus-services-auth";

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
    const body = (await request.json()) as {
      bookId?: string;
      memberId?: string;
      dueDate?: string;
      remarks?: string;
    };

    if (!body.bookId || !body.memberId) {
      return NextResponse.json({ error: "Book and Member are required." }, { status: 400 });
    }

    const [book, member] = await Promise.all([
      prisma.libraryBook.findUnique({ where: { id: body.bookId } }),
      prisma.libraryMember.findUnique({ where: { id: body.memberId } }),
    ]);

    if (!book || !book.isActive) {
      return NextResponse.json({ error: "Selected book not found." }, { status: 404 });
    }
    if (!member || !member.isActive) {
      return NextResponse.json({ error: "Selected library member not found." }, { status: 404 });
    }
    if (member.status !== "ACTIVE") {
      return NextResponse.json(
        { error: `Library card is ${member.status}. Reactivate before issuing books.` },
        { status: 400 }
      );
    }
    if (book.availableCopies < 1) {
      return NextResponse.json(
        { error: `No copies of "${book.title}" are currently available.` },
        { status: 400 }
      );
    }

    const activeIssues = await prisma.libraryIssue.findMany({
      where: {
        memberId: member.id,
        isActive: true,
        status: { in: ["ISSUED", "OVERDUE"] },
      },
      select: { id: true, bookId: true },
    });

    if (activeIssues.length >= member.maxBooksAllowed) {
      return NextResponse.json(
        {
          error: `Borrow limit reached (${activeIssues.length}/${member.maxBooksAllowed} active books). Return a book first.`,
        },
        { status: 400 }
      );
    }

    if (activeIssues.some((i) => i.bookId === book.id)) {
      return NextResponse.json(
        { error: "Member already has an active copy of this title issued." },
        { status: 400 }
      );
    }

    // Load college fine rate
    const policyKey = (book.collegeId || collegeId)
      ? `${book.collegeId || collegeId}:LIBRARY_POLICY`
      : "LIBRARY_POLICY";
    const cfgRec = await prisma.systemSetting.findUnique({ where: { key: policyKey } });
    let dailyFineRate = 20;
    if (cfgRec?.value) {
      try {
        const parsed = JSON.parse(cfgRec.value) as { dailyFineRate?: number };
        if (typeof parsed.dailyFineRate === "number") dailyFineRate = parsed.dailyFineRate;
      } catch {}
    }

    const due = body.dueDate
      ? new Date(`${body.dueDate}T18:00:00.000Z`)
      : new Date(Date.now() + member.borrowDaysLimit * 24 * 60 * 60 * 1000);

    const existingIssueCount = await prisma.libraryIssue.count({
      where: collegeId ? { collegeId } : undefined,
    });
    const issueNumber = `ISS-${new Date().getFullYear()}-${String(existingIssueCount + 1).padStart(4, "0")}`;

    const issue = await prisma.$transaction(async (tx) => {
      await tx.libraryBook.update({
        where: { id: book.id },
        data: { availableCopies: { decrement: 1 } },
      });
      return tx.libraryIssue.create({
        data: {
          issueNumber,
          bookId: book.id,
          memberId: member.id,
          studentId: member.studentId,
          facultyId: member.facultyId,
          dueDate: due,
          status: "ISSUED",
          dailyFineRate,
          remarks: body.remarks?.trim() || null,
          issuedBy: user?.name || user?.email || "Librarian",
          collegeId: book.collegeId || collegeId,
        },
      });
    });

    return NextResponse.json(issue, { status: 201 });
  } catch (error) {
    console.error("POST /api/library/issues error:", error);
    return NextResponse.json({ error: "Failed to issue book" }, { status: 500 });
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
    const { user, collegeId } = access;
    const body = (await request.json()) as {
      id: string;
      action: "RETURN" | "RENEW" | "MARK_LOST" | "PAY_FINE" | "WAIVE_FINE" | "POST_FEE";
      customFine?: number;
      finePaid?: boolean;
      postFineToFee?: boolean;
      remarks?: string;
    };

    if (!body.id || !body.action) {
      return NextResponse.json({ error: "Issue id and action are required." }, { status: 400 });
    }

    const issue = await prisma.libraryIssue.findUnique({
      where: { id: body.id },
      include: {
        book: true,
        member: true,
        student: true,
      },
    });
    if (!issue) {
      return NextResponse.json({ error: "Circulation record not found." }, { status: 404 });
    }

    const dayMs = 24 * 60 * 60 * 1000;
    const now = new Date();
    const dueEndMs = new Date(issue.dueDate).setHours(23, 59, 59, 999);
    const overdueDays =
      now.getTime() > dueEndMs ? Math.ceil((now.getTime() - dueEndMs) / dayMs) : 0;

    if (body.action === "RETURN") {
      if (issue.status === "RETURNED") {
        return NextResponse.json({ error: "Book is already returned." }, { status: 400 });
      }
      const computedFine =
        body.customFine !== undefined
          ? Math.max(0, Number(body.customFine))
          : overdueDays * issue.dailyFineRate;

      const updated = await prisma.$transaction(async (tx) => {
        if (issue.status !== "LOST") {
          const nextAvail = Math.min(issue.book.totalCopies, issue.book.availableCopies + 1);
          await tx.libraryBook.update({
            where: { id: issue.bookId },
            data: { availableCopies: nextAvail },
          });
        }

        let createdFeeId: string | null = issue.feeId;
        if (body.postFineToFee && computedFine > 0 && issue.studentId && !issue.feeId) {
          const challanNumber = await generateNextFeeChallanNumber(tx);
          const fee = await tx.fee.create({
            data: {
              studentId: issue.studentId,
              amount: computedFine,
              dueDate: new Date(Date.now() + 7 * dayMs),
              status: body.finePaid ? "PAID" : "UNPAID",
              paidAt: body.finePaid ? now : null,
              challanNumber,
              feeType: "LIBRARY_FINE",
              semester: issue.student?.currentSemester || null,
              educationLevel: issue.student?.educationLevel || "BS",
              collegeId: issue.collegeId || collegeId,
            },
          });
          createdFeeId = fee.id;
        }

        return tx.libraryIssue.update({
          where: { id: issue.id },
          data: {
            status: "RETURNED",
            returnDate: now,
            fineAmount: computedFine,
            finePaid: Boolean(body.finePaid) || computedFine === 0,
            feeId: createdFeeId,
            returnedTo: user?.name || user?.email || "Librarian",
            remarks: body.remarks !== undefined ? body.remarks : issue.remarks,
          },
        });
      });

      return NextResponse.json({ success: true, issue: updated });
    }

    if (body.action === "RENEW") {
      if (issue.status !== "ISSUED" && issue.status !== "OVERDUE") {
        return NextResponse.json({ error: "Only active loans can be renewed." }, { status: 400 });
      }
      const baseMs = Math.max(now.getTime(), new Date(issue.dueDate).getTime());
      const nextDue = new Date(baseMs + issue.member.borrowDaysLimit * dayMs);
      const updated = await prisma.libraryIssue.update({
        where: { id: issue.id },
        data: {
          dueDate: nextDue,
          status: "ISSUED",
          renewCount: { increment: 1 },
        },
      });
      return NextResponse.json({ success: true, issue: updated });
    }

    if (body.action === "MARK_LOST") {
      const replacementCost =
        body.customFine !== undefined
          ? Math.max(0, Number(body.customFine))
          : Math.max(500, issue.book.price || 500) + overdueDays * issue.dailyFineRate;

      const updated = await prisma.$transaction(async (tx) => {
        if (issue.status !== "RETURNED" && issue.status !== "LOST") {
          await tx.libraryBook.update({
            where: { id: issue.bookId },
            data: { totalCopies: Math.max(0, issue.book.totalCopies - 1) },
          });
        }
        return tx.libraryIssue.update({
          where: { id: issue.id },
          data: {
            status: "LOST",
            returnDate: now,
            fineAmount: replacementCost,
            finePaid: false,
            returnedTo: user?.name || "Librarian",
            remarks: body.remarks || "Book marked LOST",
          },
        });
      });
      return NextResponse.json({ success: true, issue: updated });
    }

    if (body.action === "PAY_FINE") {
      const updated = await prisma.$transaction(async (tx) => {
        if (issue.feeId) {
          await tx.fee.update({
            where: { id: issue.feeId },
            data: { status: "PAID", paidAt: now },
          });
        }
        return tx.libraryIssue.update({
          where: { id: issue.id },
          data: { finePaid: true, fineWaived: false },
        });
      });
      return NextResponse.json({ success: true, issue: updated });
    }

    if (body.action === "WAIVE_FINE") {
      const updated = await prisma.$transaction(async (tx) => {
        if (issue.feeId) {
          await tx.fee.update({
            where: { id: issue.feeId },
            data: { status: "WAIVED" },
          });
        }
        return tx.libraryIssue.update({
          where: { id: issue.id },
          data: { fineWaived: true },
        });
      });
      return NextResponse.json({ success: true, issue: updated });
    }

    if (body.action === "POST_FEE") {
      if (!issue.studentId) {
        return NextResponse.json(
          { error: "Fee Challan posting is supported for Student library fines." },
          { status: 400 }
        );
      }
      const amount = Math.max(0, issue.fineAmount || overdueDays * issue.dailyFineRate);
      if (amount <= 0) {
        return NextResponse.json({ error: "Fine amount is zero." }, { status: 400 });
      }
      if (issue.feeId) {
        return NextResponse.json({ error: "Fine already posted to College Fee Ledger." }, { status: 400 });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const challanNumber = await generateNextFeeChallanNumber(tx);
        const fee = await tx.fee.create({
          data: {
            studentId: issue.studentId!,
            amount,
            dueDate: new Date(Date.now() + 7 * dayMs),
            status: issue.finePaid ? "PAID" : "UNPAID",
            paidAt: issue.finePaid ? now : null,
            challanNumber,
            feeType: "LIBRARY_FINE",
            semester: issue.student?.currentSemester || null,
            educationLevel: issue.student?.educationLevel || "BS",
            collegeId: issue.collegeId || collegeId,
          },
        });
        return tx.libraryIssue.update({
          where: { id: issue.id },
          data: { feeId: fee.id, fineAmount: amount },
        });
      });
      return NextResponse.json({ success: true, issue: updated });
    }

    return NextResponse.json({ error: "Unknown circulation action" }, { status: 400 });
  } catch (error) {
    console.error("PATCH /api/library/issues error:", error);
    return NextResponse.json({ error: "Failed to process circulation update" }, { status: 500 });
  }
}
