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
      MODULES.BS_HOSTEL,
      ACTIONS.ADD
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }
    const { collegeId, user } = access;
    const body = (await request.json()) as Record<string, unknown>;
    const domain = String(body.domain || "");

    if (domain === "FEE_GENERATE") {
      const month = String(body.month || "").trim();
      const dueDateStr = String(body.dueDate || "").trim();
      const hostelIdFilter = body.hostelId ? String(body.hostelId) : "";
      const utilityCharges = Math.max(0, Number(body.utilityCharges) || 0);
      const fineAmount = Math.max(0, Number(body.fineAmount) || 0);
      const alsoCreateChallan = Boolean(body.alsoCreateChallan);

      if (!month || !dueDateStr) {
        return NextResponse.json({ error: "Billing Month and Due Date are required." }, { status: 400 });
      }

      const dueDate = new Date(`${dueDateStr}T12:00:00.000Z`);
      const activeAllotments = await prisma.hostelAllotment.findMany({
        where: {
          isActive: true,
          status: "ACTIVE",
          ...(collegeId ? { collegeId } : {}),
          ...(hostelIdFilter && hostelIdFilter !== "ALL" ? { hostelId: hostelIdFilter } : {}),
        },
        include: {
          student: { select: { id: true, currentSemester: true, educationLevel: true } },
        },
      });

      const existingBills = await prisma.hostelFee.findMany({
        where: { month, isActive: true, ...(collegeId ? { collegeId } : {}) },
        select: { allotmentId: true },
      });
      const billedSet = new Set(existingBills.map((b) => b.allotmentId));

      let createdCount = 0;
      let skippedCount = 0;

      await prisma.$transaction(async (tx) => {
        for (const all of activeAllotments) {
          if (billedSet.has(all.id)) {
            skippedCount++;
            continue;
          }
          const mess = all.messSubscribed ? all.monthlyMessFee : 0;
          const total = all.monthlyRent + mess + utilityCharges + fineAmount;

          let feeId: string | null = null;
          if (alsoCreateChallan) {
            const challanNumber = await generateNextFeeChallanNumber(tx);
            const fee = await tx.fee.create({
              data: {
                studentId: all.studentId,
                amount: total,
                dueDate,
                status: "UNPAID",
                challanNumber,
                feeType: "HOSTEL_MESS",
                semester: all.student?.currentSemester || null,
                educationLevel: all.student?.educationLevel || "BS",
                collegeId: all.collegeId || collegeId,
              },
            });
            feeId = fee.id;
          }

          await tx.hostelFee.create({
            data: {
              allotmentId: all.id,
              studentId: all.studentId,
              month,
              roomRent: all.monthlyRent,
              messCharges: mess,
              utilityCharges,
              fineAmount,
              totalAmount: total,
              dueDate,
              status: "UNPAID",
              feeId,
              collegeId: all.collegeId || collegeId,
            },
          });
          createdCount++;
        }
      });

      return NextResponse.json({ success: true, createdCount, skippedCount }, { status: 201 });
    }

    if (domain === "VISITOR_IN") {
      const allotmentId = String(body.allotmentId || "");
      const visitorName = String(body.visitorName || "").trim();
      if (!allotmentId || !visitorName) {
        return NextResponse.json(
          { error: "Student Boarder and Visitor Name are required." },
          { status: 400 }
        );
      }

      const allotment = await prisma.hostelAllotment.findUnique({ where: { id: allotmentId } });
      if (!allotment) {
        return NextResponse.json({ error: "Boarder allotment not found." }, { status: 404 });
      }

      const checkInTime =
        String(body.checkInTime || "").trim() ||
        new Date().toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        });

      const visitor = await prisma.hostelVisitor.create({
        data: {
          hostelId: allotment.hostelId,
          allotmentId: allotment.id,
          visitorName,
          relation: body.relation ? String(body.relation).trim() : null,
          visitorCnic: body.visitorCnic ? String(body.visitorCnic).trim() : null,
          visitorPhone: body.visitorPhone ? String(body.visitorPhone).trim() : null,
          purpose: body.purpose ? String(body.purpose).trim() : null,
          checkInTime,
          approvedBy: user?.name || user?.email || "Hostel Gate",
          collegeId: allotment.collegeId || collegeId,
        },
      });
      return NextResponse.json(visitor, { status: 201 });
    }

    if (domain === "COMPLAINT") {
      const hostelId = String(body.hostelId || "");
      const title = String(body.title || "").trim();
      if (!hostelId || !title) {
        return NextResponse.json(
          { error: "Hostel and Complaint Title are required." },
          { status: 400 }
        );
      }

      const complaint = await prisma.hostelComplaint.create({
        data: {
          hostelId,
          roomId: body.roomId ? String(body.roomId) : null,
          studentId: body.studentId ? String(body.studentId) : null,
          category: String(body.category || "MAINTENANCE").toUpperCase(),
          title,
          description: body.description ? String(body.description).trim() : null,
          priority: String(body.priority || "MEDIUM").toUpperCase(),
          status: "OPEN",
          collegeId,
        },
      });
      return NextResponse.json(complaint, { status: 201 });
    }

    return NextResponse.json({ error: "Unknown operation domain" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/hostel/operations error:", error);
    return NextResponse.json({ error: "Failed to save Hostel operation" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_HOSTEL,
      ACTIONS.EDIT
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }
    const { collegeId } = access;
    const body = (await request.json()) as Record<string, unknown>;
    const domain = String(body.domain || "");
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: "Record id required" }, { status: 400 });

    if (domain === "FEE_PAY" || domain === "FEE_WAIVE" || domain === "FEE_PUSH_CHALLAN") {
      const hFee = await prisma.hostelFee.findUnique({
        where: { id },
        include: { student: { select: { currentSemester: true, educationLevel: true } } },
      });
      if (!hFee) return NextResponse.json({ error: "Hostel fee bill not found" }, { status: 404 });

      const now = new Date();
      if (domain === "FEE_PAY") {
        const receiptNo = `HR-${Date.now().toString().slice(-6)}`;
        const updated = await prisma.$transaction(async (tx) => {
          if (hFee.feeId) {
            await tx.fee.update({
              where: { id: hFee.feeId },
              data: { status: "PAID", paidAt: now },
            });
          }
          return tx.hostelFee.update({
            where: { id: hFee.id },
            data: { status: "PAID", paidAt: now, receiptNo },
          });
        });
        return NextResponse.json({ success: true, fee: updated });
      }

      if (domain === "FEE_WAIVE") {
        const updated = await prisma.$transaction(async (tx) => {
          if (hFee.feeId) {
            await tx.fee.update({
              where: { id: hFee.feeId },
              data: { status: "WAIVED" },
            });
          }
          return tx.hostelFee.update({
            where: { id: hFee.id },
            data: { status: "WAIVED" },
          });
        });
        return NextResponse.json({ success: true, fee: updated });
      }

      if (domain === "FEE_PUSH_CHALLAN") {
        if (hFee.feeId) {
          return NextResponse.json({ error: "Already posted to College Fee Challan ledger." }, { status: 400 });
        }
        const updated = await prisma.$transaction(async (tx) => {
          const challanNumber = await generateNextFeeChallanNumber(tx);
          const fee = await tx.fee.create({
            data: {
              studentId: hFee.studentId,
              amount: hFee.totalAmount,
              dueDate: hFee.dueDate,
              status: hFee.status,
              paidAt: hFee.paidAt,
              challanNumber,
              feeType: "HOSTEL_MESS",
              semester: hFee.student?.currentSemester || null,
              educationLevel: hFee.student?.educationLevel || "BS",
              collegeId: hFee.collegeId || collegeId,
            },
          });
          return tx.hostelFee.update({
            where: { id: hFee.id },
            data: { feeId: fee.id },
          });
        });
        return NextResponse.json({ success: true, fee: updated });
      }
    }

    if (domain === "VISITOR_OUT") {
      const checkOutTime = new Date().toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
      const updated = await prisma.hostelVisitor.update({
        where: { id },
        data: { checkOutTime },
      });
      return NextResponse.json({ success: true, visitor: updated });
    }

    if (domain === "COMPLAINT_STATUS") {
      const nextStatus = String(body.status || "RESOLVED").toUpperCase();
      const updated = await prisma.hostelComplaint.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(body.resolutionNotes !== undefined
            ? { resolutionNotes: String(body.resolutionNotes).trim() }
            : {}),
          resolvedAt: nextStatus === "RESOLVED" || nextStatus === "CLOSED" ? new Date() : null,
        },
      });
      return NextResponse.json({ success: true, complaint: updated });
    }

    return NextResponse.json({ error: "Unsupported update domain" }, { status: 400 });
  } catch (error) {
    console.error("PATCH /api/hostel/operations error:", error);
    return NextResponse.json({ error: "Failed to update Hostel operation" }, { status: 500 });
  }
}
