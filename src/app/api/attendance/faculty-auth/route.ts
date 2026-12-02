import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import bcrypt from "bcryptjs";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { findBestFaceMatch } from "@/lib/face-biometrics";
import { getCollegeAttendancePolicy } from "@/lib/attendance-policy-server";
import {
  SessionUserContext,
  getFacultyForSessionUser,
  signFacultyAuthToken,
  verifyFacultyAuthToken,
} from "@/lib/attendance-class-auth";

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const token =
      request.headers.get("x-faculty-auth-token") || searchParams.get("token") || "";
    const verified = verifyFacultyAuthToken(token);
    const currentFaculty = await getFacultyForSessionUser(session.user as SessionUserContext);

    return NextResponse.json({
      verifiedFaculty: verified
        ? {
            facultyId: verified.facultyId,
            userId: verified.userId,
            facultyName: verified.facultyName,
            email: verified.email,
            expiresAt: verified.exp,
          }
        : null,
      sessionFaculty: currentFaculty,
    });
  } catch {
    return NextResponse.json({ verifiedFaculty: null, sessionFaculty: null });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const sessionUser = session.user as SessionUserContext;
    const body = (await request.json()) as {
      facultyId?: string;
      method: "PASSWORD" | "FACE" | "FINGERPRINT";
      email?: string;
      password?: string;
      faceDescriptor?: number[];
      credentialId?: string;
      fingerprintTemplateId?: string;
      clientDataJSON?: string;
    };

    if (!body.facultyId || !body.method) {
      return NextResponse.json(
        { error: "Concerned facultyId and verification method are required." },
        { status: 400 }
      );
    }

    const faculty = await prisma.faculty.findUnique({
      where: { id: body.facultyId },
      include: {
        user: { select: { id: true, name: true, email: true, password: true, isActive: true } },
        department: { select: { name: true } },
      },
    });

    if (!faculty || !faculty.isActive || !faculty.user || !faculty.user.isActive) {
      return NextResponse.json(
        { error: "Concerned Faculty account not found or deactivated." },
        { status: 404 }
      );
    }

    const policy = await getCollegeAttendancePolicy(faculty.collegeId || sessionUser.collegeId || null);

    if (body.method === "PASSWORD") {
      if (!body.password) {
        return NextResponse.json({ error: "Faculty password is required." }, { status: 400 });
      }
      if (body.email && body.email.trim()) {
        const cleanEmail = body.email.trim().toLowerCase();
        if (cleanEmail !== faculty.user.email.toLowerCase()) {
          return NextResponse.json(
            {
              error: `Entered Faculty Email/ID does not belong to ${faculty.user.name}.`,
            },
            { status: 401 }
          );
        }
      }
      const validPw = await bcrypt.compare(body.password, faculty.user.password);
      if (!validPw) {
        return NextResponse.json(
          { error: `Invalid password for Concerned Faculty ${faculty.user.name}.` },
          { status: 401 }
        );
      }

      const signed = signFacultyAuthToken({
        facultyId: faculty.id,
        userId: faculty.user.id,
        facultyName: faculty.user.name,
        email: faculty.user.email,
        collegeId: faculty.collegeId || null,
      });

      return NextResponse.json({
        success: true,
        facultyAuthToken: signed.token,
        expiresAt: signed.expiresAt,
        faculty: {
          id: faculty.id,
          userId: faculty.user.id,
          name: faculty.user.name,
          email: faculty.user.email,
          designation: faculty.designation || null,
          departmentName: faculty.department?.name || null,
        },
        via: "PASSWORD",
      });
    }

    const bio = await prisma.biometricProfile.findUnique({
      where: {
        subjectType_subjectId: {
          subjectType: "STAFF",
          subjectId: faculty.id,
        },
      },
    });

    if (body.method === "FACE") {
      if (!Array.isArray(body.faceDescriptor) || body.faceDescriptor.length === 0) {
        return NextResponse.json({ error: "Captured face descriptor is required." }, { status: 400 });
      }
      if (!bio?.faceDescriptorJson) {
        return NextResponse.json(
          {
            error: `No Face Biometric enrolled yet for ${faculty.user.name}. Enroll staff face first or verify via Password.`,
          },
          { status: 400 }
        );
      }
      let storedDescriptor: number[] = [];
      try {
        storedDescriptor = JSON.parse(bio.faceDescriptorJson) as number[];
      } catch {}

      const match = findBestFaceMatch(
        body.faceDescriptor,
        [
          {
            subjectId: faculty.id,
            name: faculty.user.name,
            code: faculty.user.email,
            descriptor: storedDescriptor,
          },
        ],
        policy.faceMatchThreshold
      );

      if (!match.matched || match.subjectId !== faculty.id) {
        return NextResponse.json(
          { error: match.reason || `Face did not match ${faculty.user.name}.` },
          { status: 401 }
        );
      }

      const signed = signFacultyAuthToken({
        facultyId: faculty.id,
        userId: faculty.user.id,
        facultyName: faculty.user.name,
        email: faculty.user.email,
        collegeId: faculty.collegeId || null,
      });

      return NextResponse.json({
        success: true,
        facultyAuthToken: signed.token,
        expiresAt: signed.expiresAt,
        confidence: match.confidence,
        faculty: {
          id: faculty.id,
          userId: faculty.user.id,
          name: faculty.user.name,
          email: faculty.user.email,
          designation: faculty.designation || null,
          departmentName: faculty.department?.name || null,
        },
        via: "FACE",
      });
    }

    if (body.method === "FINGERPRINT") {
      if (!bio?.webauthnCredentialId && !bio?.fingerprintTemplateId) {
        return NextResponse.json(
          {
            error: `No Fingerprint Biometric enrolled yet for ${faculty.user.name}. Enroll staff fingerprint first or verify via Password.`,
          },
          { status: 400 }
        );
      }

      const webAuthnMatch =
        Boolean(body.credentialId) &&
        Boolean(bio.webauthnCredentialId) &&
        body.credentialId === bio.webauthnCredentialId;

      const usbMatch =
        Boolean(body.fingerprintTemplateId) &&
        Boolean(bio.fingerprintTemplateId) &&
        body.fingerprintTemplateId?.trim().toLowerCase() ===
          bio.fingerprintTemplateId?.trim().toLowerCase();

      if (!webAuthnMatch && !usbMatch) {
        return NextResponse.json(
          { error: `Fingerprint did not match ${faculty.user.name}'s registered sensor ID.` },
          { status: 401 }
        );
      }

      if (webAuthnMatch && body.clientDataJSON) {
        try {
          const decoded = JSON.parse(
            Buffer.from(body.clientDataJSON, "base64url").toString("utf8")
          ) as { type?: string };
          if (decoded.type && decoded.type !== "webauthn.get") {
            return NextResponse.json({ error: "Invalid WebAuthn assertion type." }, { status: 401 });
          }
        } catch {}
      }

      const signed = signFacultyAuthToken({
        facultyId: faculty.id,
        userId: faculty.user.id,
        facultyName: faculty.user.name,
        email: faculty.user.email,
        collegeId: faculty.collegeId || null,
      });

      return NextResponse.json({
        success: true,
        facultyAuthToken: signed.token,
        expiresAt: signed.expiresAt,
        faculty: {
          id: faculty.id,
          userId: faculty.user.id,
          name: faculty.user.name,
          email: faculty.user.email,
          designation: faculty.designation || null,
          departmentName: faculty.department?.name || null,
        },
        via: "FINGERPRINT",
      });
    }

    return NextResponse.json({ error: "Unsupported verification method" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/attendance/faculty-auth error:", error);
    return NextResponse.json({ error: "Faculty verification failed" }, { status: 500 });
  }
}
