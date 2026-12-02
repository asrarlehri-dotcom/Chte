import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  parseCSVToRows,
  parseDateSafe,
  sanitizeCNIC,
  sanitizeContact,
  sanitizeEmail,
  sanitizeGender,
} from "@/lib/admissionParser";
import { calculateSessionFromYear, isValidSession } from "@/lib/sessionHelper";
import { checkPermission, MODULES, ACTIONS } from "@/lib/permissions";

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const sessionRole = (session.user as any)?.role as string | undefined;
    const sessionCollegeId = ((session.user as any)?.collegeId as string | null) ?? null;
    const body = await request.json();
    const adModule = body.educationLevel === "INTERMEDIATE" ? MODULES.INTER_ADMISSIONS : MODULES.BS_ADMISSIONS;
    const canImport =
      sessionRole &&
      ((await checkPermission(sessionRole, adModule, ACTIONS.ADD, sessionCollegeId)) ||
        (await checkPermission(sessionRole, MODULES.BS_ADMISSIONS, ACTIONS.ADD, sessionCollegeId)));
    if (!canImport) {
      return NextResponse.json({ error: "Forbidden: You do not have permission to import admissions." }, { status: 403 });
    }

    let rawRecords: Record<string, string>[] = [];
    if (body.csvText) {
      rawRecords = parseCSVToRows(body.csvText);
    } else if (Array.isArray(body.records)) {
      rawRecords = body.records;
    }

    if (!rawRecords || rawRecords.length === 0) {
      return NextResponse.json({ error: "No valid admission records found to import." }, { status: 400 });
    }

    const educationLevel = (body.educationLevel || "BS").toUpperCase();

    // Determine target college
    let targetCollegeId: string | null = sessionCollegeId || body.collegeId || null;
    if (!targetCollegeId) {
      const defaultCollege = await prisma.college.findFirst({
        where: { isActive: true },
        select: { id: true }
      });
      targetCollegeId = defaultCollege?.id || null;
    }

    // Pre-fetch programs for matching
    const programs = await prisma.program.findMany({
      where: {
        ...(targetCollegeId ? { collegeId: targetCollegeId } : {}),
        isActive: true,
      },
      select: { id: true, name: true, code: true, collegeId: true }
    });

    // Pre-fetch all active CNICs in this college to check duplicates / upsert
    const cnicsInPayload = rawRecords
      .map(r => sanitizeCNIC(r.cnic))
      .filter(Boolean) as string[];

    const existingByCnic = await prisma.admission.findMany({
      where: { cnic: { in: cnicsInPayload } },
      select: {
        id: true,
        cnic: true,
        email: true,
        status: true,
        programId: true,
        session: true,
        gender: true,
        residentAddress: true
      }
    });
    const existingAdmissionsMap = new Map(existingByCnic.map(e => [e.cnic!, e]));

    // Pre-fetch existing emails
    const emailsInPayload = rawRecords
      .map(r => sanitizeEmail(r.email))
      .filter(Boolean) as string[];

    const existingByEmail = await prisma.admission.findMany({
      where: { email: { in: emailsInPayload } },
      select: { email: true }
    });
    const existingEmailSet = new Set(existingByEmail.map(e => e.email));

    // Sequence for challans
    let sequenceSetting = await prisma.systemSetting.findUnique({
      where: { key: "CHALLAN_SEQUENCE_CURRENT" }
    });
    if (!sequenceSetting) {
      await prisma.systemSetting.create({
        data: { key: "CHALLAN_SEQUENCE_CURRENT", value: "135622565" }
      });
      sequenceSetting = await prisma.systemSetting.findUnique({
        where: { key: "CHALLAN_SEQUENCE_CURRENT" }
      });
    }
    let currentSequence = Number(sequenceSetting?.value || "135622565");

    // Fee settings
    const feeKey = educationLevel === "BS" ? "BS_ADMISSION" : "INTER_ADMISSION";
    const defaultFee = await prisma.feeSettings.findFirst({
      where: { key: feeKey, OR: [{ session: null }, { session: "" }] }
    });
    const feeAmount = defaultFee?.amount ?? (educationLevel === "BS" ? 8500 : 5000);
    const feeLabel = defaultFee?.label || (educationLevel === "BS" ? "BS Admission Fee" : "Intermediate Admission Fee");

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 14);

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const errors: { row: number; student: string; reason: string }[] = [];

    // Process each record with resilience
    for (let i = 0; i < rawRecords.length; i++) {
      const rowIdx = i + 1;
      const raw = rawRecords[i];

      const studentName = (raw.studentName || raw.name || raw.applicantName || "").trim();
      const fatherName = (raw.fatherName || raw.father || "—").trim();

      if (!studentName) {
        failedCount++;
        errors.push({ row: rowIdx, student: "Unknown", reason: "Missing Student Name: Student name is required but was left blank." });
        continue;
      }

      // Check CNIC
      const rawCnic = (raw.cnic || "").trim();
      if (!rawCnic || rawCnic.toUpperCase() === "N/A" || rawCnic === "-" || rawCnic === "NONE") {
        failedCount++;
        errors.push({
          row: rowIdx,
          student: studentName,
          reason: "Missing CNIC: CNIC / B-Form is required but was left empty or missing."
        });
        continue;
      }

      const cnicDigits = rawCnic.replace(/\D/g, "");
      let cnic = sanitizeCNIC(rawCnic) || rawCnic;

      if (cnicDigits.length < 12 && !rawCnic.match(/^(\d{4})-(\d{7})-(\d+)$/)) {
        failedCount++;
        errors.push({
          row: rowIdx,
          student: studentName,
          reason: `Invalid CNIC: '${rawCnic}' has only ${cnicDigits.length} digits (standard CNIC requires 13 digits).`
        });
        continue;
      }

      // Contact
      const rawContact = (raw.contactNumber || raw.contact || raw.phone || "").trim();
      const contactDigits = rawContact.replace(/\D/g, "");
      if (!rawContact || rawContact.toUpperCase() === "N/A" || rawContact === "-") {
        failedCount++;
        errors.push({
          row: rowIdx,
          student: studentName,
          reason: "Missing Contact Number: Student mobile number is required but was left blank."
        });
        continue;
      }
      if (contactDigits.length < 7 || contactDigits.length > 13) {
        failedCount++;
        errors.push({
          row: rowIdx,
          student: studentName,
          reason: `Invalid Contact Number: '${rawContact}' must be a valid mobile number.`
        });
        continue;
      }
      const contactNumber = sanitizeContact(rawContact);

      // Date of Birth
      const dateOfBirth = parseDateSafe(raw.dateOfBirth || raw.dob);

      // Match Program
      const rawProg = (raw.program || raw.programName || raw.course || "").trim();
      const cleanProg = rawProg.replace(/^(department\s+of|dept\s+of|department|dept)\s+/i, "").trim().toLowerCase();
      const rawLower = rawProg.toLowerCase();

      let matchedProgram = programs.find(p =>
        p.id.toLowerCase() === rawLower ||
        p.code?.toLowerCase() === rawLower ||
        p.name.toLowerCase() === rawLower ||
        p.name.toLowerCase() === cleanProg
      );

      if (!matchedProgram && (rawLower || cleanProg)) {
        matchedProgram = programs.find(p =>
          p.name.toLowerCase().includes(rawLower) ||
          rawLower.includes(p.name.toLowerCase()) ||
          p.name.toLowerCase().includes(cleanProg) ||
          cleanProg.includes(p.name.toLowerCase()) ||
          (p.code && rawLower.includes(p.code.toLowerCase()))
        );
      }

      if (!matchedProgram && cleanProg) {
        const words = cleanProg.split(/\s+/).filter(w => w.length > 2 && !["bs", "fsc", "and", "the", "for", "in"].includes(w));
        matchedProgram = programs.find(p => {
          const pLower = p.name.toLowerCase();
          return words.some(w => pLower.includes(w) || (w.length >= 4 && pLower.includes(w.slice(0, 4))));
        });
      }

      if (!matchedProgram && programs.length > 0) {
        matchedProgram = programs[0];
      }

      // Session
      let sessionVal = (raw.session || "").trim();
      if (!isValidSession(sessionVal)) {
        const year = /^\d{4}$/.test(sessionVal) ? sessionVal : new Date().getFullYear();
        sessionVal = calculateSessionFromYear(year, educationLevel === "INTERMEDIATE" ? "INTERMEDIATE" : "REGULAR");
      }

      const gender = sanitizeGender(raw.gender);
      const bsAdmissionType = raw.bsAdmissionType || "REGULAR";
      const residentAddress = raw.residentAddress || raw.address || null;
      const rawStatus = (raw.status || "").toUpperCase();
      const targetStatus = ["APPROVED", "REJECTED", "PENDING"].includes(rawStatus) ? rawStatus : "PENDING";
      const feeStatusUpper = (raw.feeStatus || "").toUpperCase();

      // Case 1: Existing student (CNIC matches in database) -> UPDATE details
      if (cnic && existingAdmissionsMap.has(cnic)) {
        try {
          const existing = existingAdmissionsMap.get(cnic)!;
          await prisma.admission.update({
            where: { id: existing.id },
            data: {
              studentName,
              fatherName,
              contactNumber,
              email: raw.email ? (sanitizeEmail(raw.email) || existing.email) : existing.email,
              programId: matchedProgram?.id || existing.programId,
              session: sessionVal || existing.session,
              gender: gender || existing.gender,
              status: ["APPROVED", "REJECTED", "PENDING"].includes(rawStatus) ? rawStatus : existing.status,
              residentAddress: residentAddress || existing.residentAddress,
            }
          });

          if (feeStatusUpper === "PAID" || feeStatusUpper === "PENDING") {
            await prisma.challan.updateMany({
              where: { cnic: cnic! },
              data: {
                status: feeStatusUpper,
                ...(feeStatusUpper === "PAID" ? { paidAt: new Date() } : {})
              }
            });
          }

          updatedCount++;
        } catch (err: any) {
          failedCount++;
          errors.push({
            row: rowIdx,
            student: studentName,
            reason: `Update failed: ${err?.message || "Unknown error"}`
          });
        }
        continue;
      }

      // Case 2: Brand new student -> INSERT
      if (!cnic) {
        const randomMid = Math.floor(1000000 + Math.random() * 9000000);
        const randomEnd = Math.floor(1 + Math.random() * 9);
        cnic = `54400-${randomMid}-${randomEnd}`;
      }

      // Email
      let email = sanitizeEmail(raw.email);
      if (email && existingEmailSet.has(email)) {
        const [userPart, domainPart] = email.split("@");
        email = `${userPart}+${Date.now().toString().slice(-4)}${i}@${domainPart}`;
      } else if (!email) {
        const cleanName = studentName.toLowerCase().replace(/[^a-z0-9]/g, "");
        const cleanCnicDigits = cnic.replace(/\D/g, "").slice(-4);
        email = `${cleanName || "student"}.${cleanCnicDigits || i}@college.edu.pk`;
      }
      existingEmailSet.add(email);

      try {
        currentSequence++;
        const challanNumber = raw.challanNumber || String(currentSequence);

        const admission = await prisma.admission.create({
          data: {
            studentName,
            fatherName,
            cnic,
            dateOfBirth,
            contactNumber,
            email,
            residentAddress,
            educationLevel,
            programId: matchedProgram?.id || null,
            bsAdmissionType: educationLevel === "BS" ? bsAdmissionType : null,
            session: sessionVal,
            gender,
            collegeId: targetCollegeId,
            status: targetStatus,
          }
        });

        await prisma.challan.create({
          data: {
            challanNumber,
            cnic,
            applicantName: studentName,
            fatherName,
            feeType: feeKey,
            feeLabel,
            amount: feeAmount,
            dueDate,
            educationLevel,
            semester: 1,
            session: sessionVal,
            gender,
            programId: matchedProgram?.id || null,
            admissionId: admission.id,
            collegeId: targetCollegeId,
            status: feeStatusUpper === "PAID" ? "PAID" : "PENDING",
            ...(feeStatusUpper === "PAID" ? { paidAt: new Date() } : {})
          }
        });

        // Add newly created cnic to map to prevent duplicates in same batch
        existingAdmissionsMap.set(cnic, { id: admission.id, cnic, email, status: targetStatus, programId: matchedProgram?.id || null, session: sessionVal, gender, residentAddress });
        importedCount++;
      } catch (err: any) {
        failedCount++;
        errors.push({
          row: rowIdx,
          student: studentName,
          reason: err?.message || "Database insert error."
        });
      }
    }

    // Persist latest challan sequence
    await prisma.systemSetting.update({
      where: { key: "CHALLAN_SEQUENCE_CURRENT" },
      data: { value: String(currentSequence + 1) }
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      total: rawRecords.length,
      imported: importedCount,
      updated: updatedCount,
      skipped: skippedCount,
      failed: failedCount,
      errors
    });
  } catch (error: any) {
    console.error("Bulk admission import error:", error);
    return NextResponse.json({ error: error?.message || "Internal server error" }, { status: 500 });
  }
}

