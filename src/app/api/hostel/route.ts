import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIONS, MODULES } from "@/lib/permissions";
import { resolveCampusServiceAccess } from "@/lib/campus-services-auth";
import { syncApprovedAdmissionsToStudents } from "@/lib/attendance-sync";

export async function GET(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_HOSTEL,
      ACTIONS.VIEW
    );
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status || 401 });
    }
    const { collegeId, canManage } = access;
    const { searchParams } = new URL(request.url);
    const doSync = searchParams.get("sync") === "true";

    if (doSync) {
      await syncApprovedAdmissionsToStudents(collegeId);
    }

    const [
      hostels,
      rooms,
      allotments,
      fees,
      visitors,
      complaints,
      students,
      facultyList,
    ] = await Promise.all([
      prisma.hostelBuilding.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          wardenFaculty: {
            select: { id: true, designation: true, user: { select: { name: true } } },
          },
        },
        orderBy: { name: "asc" },
      }),
      prisma.hostelRoom.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          hostel: { select: { id: true, name: true, code: true, defaultMonthlyRent: true } },
          allotments: {
            where: { isActive: true, status: "ACTIVE" },
            include: {
              student: {
                select: {
                  id: true,
                  rollNumber: true,
                  user: { select: { name: true } },
                  program: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: [{ hostelId: "asc" }, { roomNumber: "asc" }],
      }),
      prisma.hostelAllotment.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          hostel: { select: { id: true, name: true, code: true, genderType: true } },
          room: { select: { id: true, roomNumber: true, floor: true, roomType: true } },
          student: {
            include: {
              user: { select: { name: true, email: true } },
              program: { select: { id: true, name: true } },
            },
          },
          feeRecords: {
            where: { isActive: true, status: "UNPAID" },
            select: { id: true, totalAmount: true },
          },
        },
        orderBy: [{ status: "asc" }, { allotmentDate: "desc" }],
      }),
      prisma.hostelFee.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          student: {
            select: {
              id: true,
              rollNumber: true,
              user: { select: { name: true } },
            },
          },
          allotment: {
            select: {
              id: true,
              allotmentNo: true,
              hostel: { select: { name: true, code: true } },
              room: { select: { roomNumber: true } },
            },
          },
        },
        orderBy: [{ month: "desc" }, { createdAt: "desc" }],
      }),
      prisma.hostelVisitor.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          allotment: {
            select: {
              id: true,
              allotmentNo: true,
              hostel: { select: { name: true, code: true } },
              room: { select: { roomNumber: true } },
              student: {
                select: { rollNumber: true, user: { select: { name: true } } },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 200,
      }),
      prisma.hostelComplaint.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          hostel: { select: { id: true, name: true, code: true } },
          room: { select: { id: true, roomNumber: true } },
          student: { select: { id: true, rollNumber: true, user: { select: { name: true } } } },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      prisma.student.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: {
          user: { select: { name: true } },
          program: { select: { name: true } },
        },
        orderBy: { rollNumber: "asc" },
      }),
      prisma.faculty.findMany({
        where: { isActive: true, ...(collegeId ? { collegeId } : {}) },
        include: { user: { select: { name: true } } },
        orderBy: { user: { name: "asc" } },
      }),
    ]);

    const enrichedRooms = rooms.map((r) => {
      const occupiedBeds = r.allotments.length;
      const vacantBeds = Math.max(0, r.capacity - occupiedBeds);
      return {
        ...r,
        occupiedBeds,
        vacantBeds,
      };
    });

    const roomsByHostel = new Map<string, typeof enrichedRooms>();
    for (const r of enrichedRooms) {
      const arr = roomsByHostel.get(r.hostelId) || [];
      arr.push(r);
      roomsByHostel.set(r.hostelId, arr);
    }

    const enrichedHostels = hostels.map((h) => {
      const hRooms = roomsByHostel.get(h.id) || [];
      const totalCapacity = hRooms.reduce((a, r) => a + r.capacity, 0);
      const occupiedBeds = hRooms.reduce((a, r) => a + r.occupiedBeds, 0);
      return {
        ...h,
        roomCount: hRooms.length,
        totalCapacity,
        occupiedBeds,
        vacantBeds: Math.max(0, totalCapacity - occupiedBeds),
      };
    });

    const enrichedAllotments = allotments.map((a) => ({
      ...a,
      unpaidAmount: a.feeRecords.reduce((acc, f) => acc + f.totalAmount, 0),
    }));

    return NextResponse.json({
      hostels: enrichedHostels,
      rooms: enrichedRooms,
      allotments: enrichedAllotments,
      fees,
      visitors,
      complaints,
      students: students.map((s) => ({
        id: s.id,
        rollNumber: s.rollNumber,
        name: s.user?.name || "Student",
        fatherName: s.fatherName,
        contactNumber: s.contactNumber,
        programName: s.program?.name || s.educationLevel,
        session: s.session,
      })),
      facultyList: facultyList.map((f) => ({
        id: f.id,
        name: f.user?.name || "Faculty",
        designation: f.designation,
        contactNumber: f.contactNumber,
      })),
      canManage,
      collegeId,
    });
  } catch (error) {
    console.error("GET /api/hostel error:", error);
    return NextResponse.json({ error: "Failed to load Hostel data" }, { status: 500 });
  }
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
    const body = (await request.json()) as Record<string, unknown>;
    const entity = String(body.entity || "HOSTEL");

    if (entity === "HOSTEL") {
      const name = String(body.name || "").trim();
      const code = String(body.code || "").trim().toUpperCase();
      if (!name || !code) {
        return NextResponse.json({ error: "Hostel Name and Code are required." }, { status: 400 });
      }
      const dup = await prisma.hostelBuilding.findFirst({ where: { collegeId, code } });
      if (dup) {
        return NextResponse.json({ error: `Hostel code "${code}" already exists.` }, { status: 400 });
      }

      const created = await prisma.hostelBuilding.create({
        data: {
          name,
          code,
          genderType: String(body.genderType || "MALE"),
          wardenName: body.wardenName ? String(body.wardenName).trim() : null,
          wardenPhone: body.wardenPhone ? String(body.wardenPhone).trim() : null,
          wardenFacultyId: body.wardenFacultyId ? String(body.wardenFacultyId) : null,
          address: body.address ? String(body.address).trim() : null,
          totalFloors: Math.max(1, parseInt(String(body.totalFloors || "2"), 10) || 2),
          defaultMonthlyRent: Number(body.defaultMonthlyRent) >= 0 ? Number(body.defaultMonthlyRent) : 3000,
          defaultMessFee: Number(body.defaultMessFee) >= 0 ? Number(body.defaultMessFee) : 6500,
          securityDeposit: Number(body.securityDeposit) >= 0 ? Number(body.securityDeposit) : 5000,
          collegeId,
        },
      });

      await prisma.auditLog.create({
        data: {
          userEmail: user?.email || null,
          userName: user?.name || null,
          action: "CREATE",
          entity: "HostelBuilding",
          entityId: created.id,
          description: `Hostel "${created.name}" (${created.code}) created`,
          collegeId,
        },
      });

      return NextResponse.json(created, { status: 201 });
    }

    if (entity === "ROOM") {
      const hostelId = String(body.hostelId || "");
      const hostel = await prisma.hostelBuilding.findUnique({ where: { id: hostelId } });
      if (!hostel) {
        return NextResponse.json({ error: "Hostel building not found." }, { status: 404 });
      }

      // Batch room generator option
      if (body.action === "BULK_CREATE_ROOMS") {
        const prefix = String(body.prefix || "").trim();
        const startNo = parseInt(String(body.startNo || "101"), 10) || 101;
        const count = Math.min(50, Math.max(1, parseInt(String(body.count || "5"), 10) || 5));
        const capacity = Math.max(1, parseInt(String(body.capacity || "3"), 10) || 3);
        const floor = String(body.floor || "1st Floor");
        const roomType = String(body.roomType || "TRIPLE");
        const monthlyRent =
          body.monthlyRent !== undefined && body.monthlyRent !== ""
            ? Number(body.monthlyRent)
            : null;
        const facilities = body.facilities ? String(body.facilities).trim() : null;

        let createdCount = 0;
        for (let i = 0; i < count; i++) {
          const roomNo = `${prefix}${startNo + i}`;
          try {
            await prisma.hostelRoom.create({
              data: {
                hostelId,
                roomNumber: roomNo,
                floor,
                roomType,
                capacity,
                monthlyRent,
                facilities,
                status: "AVAILABLE",
                collegeId: hostel.collegeId || collegeId,
              },
            });
            createdCount++;
          } catch {
            // skip existing roomNumber duplicates cleanly
          }
        }
        return NextResponse.json({ success: true, createdCount }, { status: 201 });
      }

      const roomNumber = String(body.roomNumber || "").trim();
      if (!roomNumber) {
        return NextResponse.json({ error: "Room Number is required." }, { status: 400 });
      }

      const existing = await prisma.hostelRoom.findFirst({
        where: { hostelId, roomNumber },
      });
      if (existing) {
        return NextResponse.json(
          { error: `Room "${roomNumber}" already exists in ${hostel.name}.` },
          { status: 400 }
        );
      }

      const created = await prisma.hostelRoom.create({
        data: {
          hostelId,
          roomNumber,
          floor: String(body.floor || "Ground Floor"),
          roomType: String(body.roomType || "TRIPLE"),
          capacity: Math.max(1, parseInt(String(body.capacity || "3"), 10) || 3),
          monthlyRent:
            body.monthlyRent !== undefined && body.monthlyRent !== ""
              ? Number(body.monthlyRent)
              : null,
          facilities: body.facilities ? String(body.facilities).trim() : null,
          status: String(body.status || "AVAILABLE"),
          collegeId: hostel.collegeId || collegeId,
        },
      });
      return NextResponse.json(created, { status: 201 });
    }

    return NextResponse.json({ error: "Unsupported entity type" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/hostel error:", error);
    return NextResponse.json({ error: "Failed to save Hostel/Room" }, { status: 500 });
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
    const body = (await request.json()) as Record<string, unknown>;
    const entity = String(body.entity || "HOSTEL");
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    if (entity === "HOSTEL") {
      const updated = await prisma.hostelBuilding.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
          ...(body.code !== undefined ? { code: String(body.code).trim().toUpperCase() } : {}),
          ...(body.genderType !== undefined ? { genderType: String(body.genderType) } : {}),
          ...(body.wardenName !== undefined ? { wardenName: body.wardenName ? String(body.wardenName).trim() : null } : {}),
          ...(body.wardenPhone !== undefined ? { wardenPhone: body.wardenPhone ? String(body.wardenPhone).trim() : null } : {}),
          ...(body.wardenFacultyId !== undefined ? { wardenFacultyId: body.wardenFacultyId ? String(body.wardenFacultyId) : null } : {}),
          ...(body.defaultMonthlyRent !== undefined ? { defaultMonthlyRent: Number(body.defaultMonthlyRent) } : {}),
          ...(body.defaultMessFee !== undefined ? { defaultMessFee: Number(body.defaultMessFee) } : {}),
          ...(body.securityDeposit !== undefined ? { securityDeposit: Number(body.securityDeposit) } : {}),
        },
      });
      return NextResponse.json(updated);
    }

    if (entity === "ROOM") {
      const activeOccupants = await prisma.hostelAllotment.count({
        where: { roomId: id, isActive: true, status: "ACTIVE" },
      });
      const requestedCap =
        body.capacity !== undefined
          ? Math.max(activeOccupants, parseInt(String(body.capacity), 10) || 1)
          : undefined;
      let nextStatus = body.status ? String(body.status) : undefined;
      if (nextStatus && nextStatus !== "MAINTENANCE" && requestedCap !== undefined) {
        nextStatus = activeOccupants >= requestedCap ? "FULL" : "AVAILABLE";
      }

      const updated = await prisma.hostelRoom.update({
        where: { id },
        data: {
          ...(body.roomNumber !== undefined ? { roomNumber: String(body.roomNumber).trim() } : {}),
          ...(body.floor !== undefined ? { floor: String(body.floor) } : {}),
          ...(body.roomType !== undefined ? { roomType: String(body.roomType) } : {}),
          ...(requestedCap !== undefined ? { capacity: requestedCap } : {}),
          ...(body.monthlyRent !== undefined
            ? { monthlyRent: body.monthlyRent === "" || body.monthlyRent === null ? null : Number(body.monthlyRent) }
            : {}),
          ...(body.facilities !== undefined ? { facilities: body.facilities ? String(body.facilities).trim() : null } : {}),
          ...(nextStatus ? { status: nextStatus } : {}),
        },
      });
      return NextResponse.json(updated);
    }

    return NextResponse.json({ error: "Unsupported entity" }, { status: 400 });
  } catch (error) {
    console.error("PATCH /api/hostel error:", error);
    return NextResponse.json({ error: "Failed to update Hostel/Room" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await resolveCampusServiceAccess(
      request.url,
      MODULES.BS_HOSTEL,
      ACTIONS.DELETE
    );
    if (!access.ok || !access.canManage) {
      return NextResponse.json({ error: access.error || "Forbidden" }, { status: access.status || 403 });
    }
    const { searchParams } = new URL(request.url);
    const entity = searchParams.get("entity") || "ROOM";
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

    if (entity === "HOSTEL") {
      const activeCount = await prisma.hostelAllotment.count({
        where: { hostelId: id, isActive: true, status: "ACTIVE" },
      });
      if (activeCount > 0) {
        return NextResponse.json(
          { error: `Cannot delete Hostel while ${activeCount} boarder(s) are currently active.` },
          { status: 400 }
        );
      }
      await prisma.hostelBuilding.update({ where: { id }, data: { isActive: false } });
      return NextResponse.json({ success: true });
    }

    const activeCount = await prisma.hostelAllotment.count({
      where: { roomId: id, isActive: true, status: "ACTIVE" },
    });
    if (activeCount > 0) {
      return NextResponse.json(
        { error: `Cannot delete Room while ${activeCount} student(s) are allotted.` },
        { status: 400 }
      );
    }
    await prisma.hostelRoom.update({ where: { id }, data: { isActive: false } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/hostel error:", error);
    return NextResponse.json({ error: "Failed to delete Hostel/Room" }, { status: 500 });
  }
}
