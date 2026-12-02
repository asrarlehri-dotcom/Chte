import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIONS, MODULES } from "@/lib/permissions";
import { resolveCampusServiceAccess } from "@/lib/campus-services-auth";

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function syncRoomOccupancyStatus(tx: PrismaTx, roomId: string) {
  const room = await tx.hostelRoom.findUnique({ where: { id: roomId } });
  if (!room || room.status === "MAINTENANCE") return;
  const occupied = await tx.hostelAllotment.count({
    where: { roomId, isActive: true, status: "ACTIVE" },
  });
  await tx.hostelRoom.update({
    where: { id: roomId },
    data: { status: occupied >= room.capacity ? "FULL" : "AVAILABLE" },
  });
}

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
    const body = (await request.json()) as {
      studentId?: string;
      hostelId?: string;
      roomId?: string;
      bedNumber?: string;
      monthlyRent?: number;
      messSubscribed?: boolean;
      monthlyMessFee?: number;
      securityDeposit?: number;
      depositPaid?: boolean;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      homeDistrict?: string;
      remarks?: string;
    };

    if (!body.studentId || !body.hostelId || !body.roomId) {
      return NextResponse.json(
        { error: "Student, Hostel Building, and Room are required." },
        { status: 400 }
      );
    }

    const existingActive = await prisma.hostelAllotment.findFirst({
      where: { studentId: body.studentId, isActive: true, status: "ACTIVE" },
      include: { hostel: true, room: true },
    });
    if (existingActive) {
      return NextResponse.json(
        {
          error: `Student already has an active room allotment (${existingActive.hostel.name} • Room ${existingActive.room.roomNumber}). Vacate or transfer instead.`,
        },
        { status: 400 }
      );
    }

    const [hostel, room] = await Promise.all([
      prisma.hostelBuilding.findUnique({ where: { id: body.hostelId } }),
      prisma.hostelRoom.findUnique({ where: { id: body.roomId } }),
    ]);

    if (!hostel || !room || room.hostelId !== hostel.id) {
      return NextResponse.json({ error: "Invalid Hostel or Room selection." }, { status: 400 });
    }
    if (room.status === "MAINTENANCE") {
      return NextResponse.json(
        { error: `Room ${room.roomNumber} is currently under MAINTENANCE.` },
        { status: 400 }
      );
    }

    const currentOccupants = await prisma.hostelAllotment.count({
      where: { roomId: room.id, isActive: true, status: "ACTIVE" },
    });
    if (currentOccupants >= room.capacity) {
      return NextResponse.json(
        { error: `Room ${room.roomNumber} is FULL (${currentOccupants}/${room.capacity} beds).` },
        { status: 400 }
      );
    }

    const count = await prisma.hostelAllotment.count({
      where: (hostel.collegeId || collegeId) ? { collegeId: hostel.collegeId || collegeId } : undefined,
    });
    const allotmentNo = `HST-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

    const created = await prisma.$transaction(async (tx) => {
      const allotment = await tx.hostelAllotment.create({
        data: {
          allotmentNo,
          hostelId: hostel.id,
          roomId: room.id,
          studentId: body.studentId!,
          bedNumber: body.bedNumber?.trim() || `Bed ${currentOccupants + 1}`,
          status: "ACTIVE",
          monthlyRent:
            body.monthlyRent !== undefined
              ? Number(body.monthlyRent)
              : room.monthlyRent ?? hostel.defaultMonthlyRent,
          messSubscribed: body.messSubscribed !== undefined ? Boolean(body.messSubscribed) : true,
          monthlyMessFee:
            body.monthlyMessFee !== undefined ? Number(body.monthlyMessFee) : hostel.defaultMessFee,
          securityDeposit:
            body.securityDeposit !== undefined ? Number(body.securityDeposit) : hostel.securityDeposit,
          depositPaid: Boolean(body.depositPaid),
          emergencyContactName: body.emergencyContactName?.trim() || null,
          emergencyContactPhone: body.emergencyContactPhone?.trim() || null,
          homeDistrict: body.homeDistrict?.trim() || null,
          remarks: body.remarks?.trim() || null,
          allottedBy: user?.name || user?.email || "Warden",
          collegeId: hostel.collegeId || collegeId,
        },
      });
      await syncRoomOccupancyStatus(tx, room.id);
      return allotment;
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("POST /api/hostel/allotments error:", error);
    return NextResponse.json({ error: "Failed to allot hostel room" }, { status: 500 });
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
    const body = (await request.json()) as {
      id: string;
      action: "TRANSFER" | "VACATE" | "UPDATE";
      newRoomId?: string;
      newHostelId?: string;
      bedNumber?: string;
      monthlyRent?: number;
      monthlyMessFee?: number;
      messSubscribed?: boolean;
      depositPaid?: boolean;
      remarks?: string;
    };

    if (!body.id || !body.action) {
      return NextResponse.json({ error: "Allotment id and action required." }, { status: 400 });
    }

    const existing = await prisma.hostelAllotment.findUnique({ where: { id: body.id } });
    if (!existing) {
      return NextResponse.json({ error: "Allotment not found." }, { status: 404 });
    }

    if (body.action === "TRANSFER") {
      if (!body.newRoomId) {
        return NextResponse.json({ error: "Target room is required for transfer." }, { status: 400 });
      }
      const targetRoom = await prisma.hostelRoom.findUnique({ where: { id: body.newRoomId } });
      if (!targetRoom || targetRoom.status === "MAINTENANCE") {
        return NextResponse.json({ error: "Target room is unavailable or under maintenance." }, { status: 400 });
      }
      const occupied = await prisma.hostelAllotment.count({
        where: { roomId: targetRoom.id, isActive: true, status: "ACTIVE" },
      });
      if (targetRoom.id !== existing.roomId && occupied >= targetRoom.capacity) {
        return NextResponse.json({ error: `Room ${targetRoom.roomNumber} is already FULL.` }, { status: 400 });
      }

      const oldRoomId = existing.roomId;
      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.hostelAllotment.update({
          where: { id: existing.id },
          data: {
            hostelId: body.newHostelId || targetRoom.hostelId,
            roomId: targetRoom.id,
            bedNumber: body.bedNumber?.trim() || existing.bedNumber,
            ...(body.monthlyRent !== undefined ? { monthlyRent: Number(body.monthlyRent) } : {}),
            ...(body.remarks !== undefined ? { remarks: body.remarks } : {}),
          },
        });
        await syncRoomOccupancyStatus(tx, oldRoomId);
        await syncRoomOccupancyStatus(tx, targetRoom.id);
        return res;
      });
      return NextResponse.json({ success: true, allotment: updated });
    }

    if (body.action === "VACATE") {
      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.hostelAllotment.update({
          where: { id: existing.id },
          data: {
            status: "VACATED",
            vacateDate: new Date(),
            ...(body.remarks ? { remarks: body.remarks } : {}),
          },
        });
        await syncRoomOccupancyStatus(tx, existing.roomId);
        return res;
      });
      return NextResponse.json({ success: true, allotment: updated });
    }

    if (body.action === "UPDATE") {
      const updated = await prisma.hostelAllotment.update({
        where: { id: existing.id },
        data: {
          ...(body.bedNumber !== undefined ? { bedNumber: body.bedNumber } : {}),
          ...(body.monthlyRent !== undefined ? { monthlyRent: Number(body.monthlyRent) } : {}),
          ...(body.monthlyMessFee !== undefined ? { monthlyMessFee: Number(body.monthlyMessFee) } : {}),
          ...(body.messSubscribed !== undefined ? { messSubscribed: Boolean(body.messSubscribed) } : {}),
          ...(body.depositPaid !== undefined ? { depositPaid: Boolean(body.depositPaid) } : {}),
          ...(body.remarks !== undefined ? { remarks: body.remarks } : {}),
        },
      });
      return NextResponse.json({ success: true, allotment: updated });
    }

    return NextResponse.json({ error: "Invalid allotment action" }, { status: 400 });
  } catch (error) {
    console.error("PATCH /api/hostel/allotments error:", error);
    return NextResponse.json({ error: "Failed to update allotment" }, { status: 500 });
  }
}
