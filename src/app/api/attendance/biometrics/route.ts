import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

interface SessionUserMeta {
  role?: string;
  collegeId?: string | null;
}

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const { searchParams } = new URL(request.url);
    const subjectType = searchParams.get("subjectType");
    const subjectId = searchParams.get("subjectId");
    const collegeId =
      searchParams.get("collegeId") ||
      (user.role !== "CHTE_ADMIN" && user.role !== "SUPER_ADMIN" ? user.collegeId || undefined : undefined);

    const profiles = await prisma.biometricProfile.findMany({
      where: {
        isActive: true,
        ...(subjectType ? { subjectType } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(collegeId ? { collegeId } : {}),
      },
    });

    return NextResponse.json(
      profiles.map((p) => {
        let faceDescriptor: number[] | null = null;
        if (p.faceDescriptorJson) {
          try {
            const parsed = JSON.parse(p.faceDescriptorJson);
            if (Array.isArray(parsed)) faceDescriptor = parsed;
          } catch {}
        }
        return {
          id: p.id,
          subjectType: p.subjectType,
          subjectId: p.subjectId,
          hasFace: Boolean(faceDescriptor && faceDescriptor.length > 0),
          faceDescriptor,
          facePhotoUrl: p.facePhotoUrl,
          faceUpdatedAt: p.faceUpdatedAt,
          hasFingerprint: Boolean(p.webauthnCredentialId || p.fingerprintTemplateId),
          webauthnCredentialId: p.webauthnCredentialId,
          fingerprintTemplateId: p.fingerprintTemplateId,
          fingerprintEnrolledAt: p.fingerprintEnrolledAt,
        };
      })
    );
  } catch (error) {
    console.error("GET /api/attendance/biometrics error:", error);
    return NextResponse.json({ error: "Failed to load biometric profiles" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = session.user as SessionUserMeta;
    const body = (await request.json()) as {
      subjectType: "STUDENT" | "STAFF";
      subjectId: string;
      collegeId?: string;
      faceDescriptor?: number[];
      facePhotoUrl?: string;
      webauthnCredentialId?: string;
      webauthnPublicKey?: string;
      fingerprintTemplateId?: string;
    };

    if (!body.subjectType || !body.subjectId) {
      return NextResponse.json({ error: "subjectType and subjectId are required" }, { status: 400 });
    }

    const collegeId = body.collegeId || user.collegeId || null;

    const existing = await prisma.biometricProfile.findUnique({
      where: {
        subjectType_subjectId: {
          subjectType: body.subjectType,
          subjectId: body.subjectId,
        },
      },
    });

    const updateData: Record<string, unknown> = {
      isActive: true,
      ...(collegeId ? { collegeId } : {}),
    };

    if (Array.isArray(body.faceDescriptor) && body.faceDescriptor.length > 0) {
      updateData.faceDescriptorJson = JSON.stringify(body.faceDescriptor);
      updateData.faceUpdatedAt = new Date();
    }
    if (typeof body.facePhotoUrl === "string" && body.facePhotoUrl) {
      updateData.facePhotoUrl = body.facePhotoUrl;
    }
    if (typeof body.webauthnCredentialId === "string" && body.webauthnCredentialId) {
      updateData.webauthnCredentialId = body.webauthnCredentialId;
      updateData.fingerprintEnrolledAt = new Date();
    }
    if (typeof body.webauthnPublicKey === "string" && body.webauthnPublicKey) {
      updateData.webauthnPublicKey = body.webauthnPublicKey;
    }
    if (typeof body.fingerprintTemplateId === "string") {
      updateData.fingerprintTemplateId = body.fingerprintTemplateId.trim() || null;
      if (body.fingerprintTemplateId.trim()) {
        updateData.fingerprintEnrolledAt = new Date();
      }
    }

    const saved = existing
      ? await prisma.biometricProfile.update({
          where: { id: existing.id },
          data: updateData,
        })
      : await prisma.biometricProfile.create({
          data: {
            subjectType: body.subjectType,
            subjectId: body.subjectId,
            collegeId,
            ...(updateData as Record<string, never>),
          },
        });

    return NextResponse.json({ success: true, profile: saved });
  } catch (error) {
    console.error("POST /api/attendance/biometrics error:", error);
    return NextResponse.json({ error: "Failed to save biometric profile" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const subjectType = searchParams.get("subjectType");
    const subjectId = searchParams.get("subjectId");
    const mode = searchParams.get("mode") || "all";

    if (!subjectType || !subjectId) {
      return NextResponse.json({ error: "subjectType and subjectId are required" }, { status: 400 });
    }

    const existing = await prisma.biometricProfile.findUnique({
      where: { subjectType_subjectId: { subjectType, subjectId } },
    });

    if (!existing) {
      return NextResponse.json({ success: true });
    }

    if (mode === "face") {
      await prisma.biometricProfile.update({
        where: { id: existing.id },
        data: { faceDescriptorJson: null, facePhotoUrl: null, faceUpdatedAt: null },
      });
    } else if (mode === "fingerprint") {
      await prisma.biometricProfile.update({
        where: { id: existing.id },
        data: { webauthnCredentialId: null, webauthnPublicKey: null, fingerprintTemplateId: null, fingerprintEnrolledAt: null },
      });
    } else {
      await prisma.biometricProfile.delete({ where: { id: existing.id } });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/attendance/biometrics error:", error);
    return NextResponse.json({ error: "Failed to clear biometric data" }, { status: 500 });
  }
}
