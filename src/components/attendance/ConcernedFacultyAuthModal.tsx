"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  ShieldCheck,
  KeyRound,
  ScanFace,
  Fingerprint,
  X,
  CheckCircle2,
  AlertCircle,
  Lock,
} from "lucide-react";
import { extractFaceDescriptorFromSource } from "@/lib/face-biometrics";
import {
  isWebAuthnBiometricAvailable,
  scanExternalUsbFingerprint,
  verifyFingerprintAssertion,
} from "@/lib/fingerprint-biometrics";

export interface FacultyAuthTarget {
  id: string;
  userId?: string;
  name: string;
  email: string;
  designation?: string | null;
  hasFace?: boolean;
  hasFingerprint?: boolean;
  webauthnCredentialId?: string | null;
  fingerprintTemplateId?: string | null;
}

interface ConcernedFacultyAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  faculty: FacultyAuthTarget;
  classLabel: string;
  scannerBridgeUrl: string;
  onAuthenticated: (result: {
    facultyId: string;
    facultyName: string;
    token: string;
    expiresAt: number;
    via: string;
  }) => void;
}

export default function ConcernedFacultyAuthModal({
  isOpen,
  onClose,
  faculty,
  classLabel,
  scannerBridgeUrl,
  onAuthenticated,
}: ConcernedFacultyAuthModalProps) {
  const [tab, setTab] = useState<"PASSWORD" | "FACE" | "FINGERPRINT">("PASSWORD");
  const [emailInput, setEmailInput] = useState(faculty.email || "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Face camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  // Fingerprint state
  const [webAuthnAvail, setWebAuthnAvail] = useState({ supported: false, platformSensor: false });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    void Promise.resolve().then(() => setCameraReady(false));
  }, []);

  const startCamera = useCallback(async () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Camera access requires HTTPS or localhost.");
      setCameraReady(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setError("");
      setCameraReady(true);
    } catch (err) {
      setCameraReady(false);
      setError(
        err instanceof Error ? `Camera error: ${err.message}` : "Unable to access webcam."
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    void isWebAuthnBiometricAvailable().then((info) => {
      if (active) setWebAuthnAvail(info);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen || tab !== "FACE") {
      stopCamera();
      return;
    }
    const timer = setTimeout(() => {
      void startCamera();
    }, 0);
    return () => {
      clearTimeout(timer);
      stopCamera();
    };
  }, [isOpen, tab, startCamera, stopCamera]);

  if (!isOpen) return null;

  const submitPasswordAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError("Enter faculty password to authorize class attendance.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/attendance/faculty-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facultyId: faculty.id,
          method: "PASSWORD",
          email: emailInput.trim(),
          password,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        facultyAuthToken?: string;
        expiresAt?: number;
        via?: string;
        error?: string;
      };
      if (!res.ok || !json.facultyAuthToken) {
        setError(json.error || "Invalid faculty credentials.");
        return;
      }
      setSuccessMsg(`Authorized by Faculty ID: ${faculty.name}`);
      onAuthenticated({
        facultyId: faculty.id,
        facultyName: faculty.name,
        token: json.facultyAuthToken,
        expiresAt: json.expiresAt || Date.now() + 3600000,
        via: json.via || "PASSWORD",
      });
      onClose();
    } catch {
      setError("Network error while verifying faculty credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFacultyFaceVerify = async () => {
    if (!videoRef.current || !cameraReady) return;
    setSubmitting(true);
    setError("");
    try {
      const extracted = await extractFaceDescriptorFromSource(videoRef.current);
      if (!extracted.ok || !extracted.descriptor) {
        setError(extracted.error || "Could not detect face cleanly.");
        return;
      }
      const res = await fetch("/api/attendance/faculty-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facultyId: faculty.id,
          method: "FACE",
          faceDescriptor: extracted.descriptor,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        facultyAuthToken?: string;
        expiresAt?: number;
        confidence?: number;
        via?: string;
        error?: string;
      };
      if (!res.ok || !json.facultyAuthToken) {
        setError(json.error || "Face did not match Concerned Faculty.");
        return;
      }
      setSuccessMsg(
        `Face Verified (${json.confidence ?? 90}%): ${faculty.name} authorized.`
      );
      onAuthenticated({
        facultyId: faculty.id,
        facultyName: faculty.name,
        token: json.facultyAuthToken,
        expiresAt: json.expiresAt || Date.now() + 3600000,
        via: json.via || "FACE",
      });
      onClose();
    } catch {
      setError("Network error during faculty face verification.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFacultyFingerprintVerify = async (source: "WEBAUTHN" | "USB") => {
    setSubmitting(true);
    setError("");
    try {
      const pool = [
        {
          subjectId: faculty.id,
          name: faculty.name,
          code: faculty.email,
          credentialId: faculty.webauthnCredentialId,
          fingerprintTemplateId: faculty.fingerprintTemplateId,
        },
      ];
      const verifyRes =
        source === "WEBAUTHN"
          ? await verifyFingerprintAssertion(pool)
          : await scanExternalUsbFingerprint(scannerBridgeUrl, pool);

      if (!verifyRes.ok) {
        setError(verifyRes.error || "Fingerprint verification failed.");
        return;
      }

      const res = await fetch("/api/attendance/faculty-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facultyId: faculty.id,
          method: "FINGERPRINT",
          credentialId: verifyRes.credentialId,
          fingerprintTemplateId: verifyRes.fingerprintTemplateId,
          clientDataJSON: verifyRes.clientDataJSON,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        facultyAuthToken?: string;
        expiresAt?: number;
        via?: string;
        error?: string;
      };
      if (!res.ok || !json.facultyAuthToken) {
        setError(json.error || "Server rejected fingerprint verification.");
        return;
      }

      setSuccessMsg(`Fingerprint Verified: ${faculty.name} authorized.`);
      onAuthenticated({
        facultyId: faculty.id,
        facultyName: faculty.name,
        token: json.facultyAuthToken,
        expiresAt: json.expiresAt || Date.now() + 3600000,
        via: json.via || "FINGERPRINT",
      });
      onClose();
    } catch {
      setError("Fingerprint verification failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto print:hidden">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/25 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight">
                Verify Concerned Faculty ID
              </h3>
              <p className="text-[11px] text-indigo-200/85">
                {classLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Concerned Faculty Target Card */}
          <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-black uppercase tracking-wider text-indigo-600">
                Assigned Concerned Faculty
              </div>
              <div className="text-sm font-black text-slate-900">
                {faculty.name}
                {faculty.designation ? ` — ${faculty.designation}` : ""}
              </div>
              <div className="text-[11px] font-mono text-slate-600">{faculty.email}</div>
            </div>
            <ShieldCheck className="w-7 h-7 text-indigo-600 shrink-0" />
          </div>

          {/* Method Switcher Tabs */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
            {[
              { id: "PASSWORD" as const, label: "Faculty Password", icon: KeyRound },
              { id: "FACE" as const, label: "Faculty Face ID", icon: ScanFace },
              { id: "FINGERPRINT" as const, label: "Fingerprint", icon: Fingerprint },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setError("");
                  }}
                  className={`py-2 px-2 rounded-lg text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    tab === item.id
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* TAB 1: PASSWORD */}
          {tab === "PASSWORD" && (
            <form onSubmit={submitPasswordAuth} className="space-y-3">
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">
                  Faculty ID / Email
                </label>
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono font-bold bg-slate-50"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">
                  Faculty Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter teacher password..."
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? "Verifying Concerned Faculty..."
                  : `Verify & Unlock Attendance for ${faculty.name}`}
              </button>
            </form>
          )}

          {/* TAB 2: FACULTY FACE SCAN */}
          {tab === "FACE" && (
            <div className="space-y-3">
              <div className="relative bg-slate-950 rounded-2xl overflow-hidden aspect-[4/3] border border-slate-800">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-40 h-52 rounded-[999px] border-2 border-dashed border-emerald-400/75" />
                </div>
              </div>
              {!faculty.hasFace && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 font-semibold">
                  {faculty.name} does not have a Staff Face template enrolled yet. Enroll in Staff Attendance or use Faculty Password above.
                </p>
              )}
              <button
                type="button"
                disabled={submitting || !cameraReady}
                onClick={handleFacultyFaceVerify}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer"
              >
                {submitting ? "Verifying Face..." : `Verify ${faculty.name} via Face Recognition`}
              </button>
            </div>
          )}

          {/* TAB 3: FACULTY FINGERPRINT */}
          {tab === "FINGERPRINT" && (
            <div className="space-y-3">
              {!faculty.hasFingerprint && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 font-semibold">
                  {faculty.name} has no enrolled Fingerprint credential yet. Enroll in Staff Attendance or use Faculty Password.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting || !webAuthnAvail.supported || !faculty.webauthnCredentialId}
                  onClick={() => handleFacultyFingerprintVerify("WEBAUTHN")}
                  className="py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>Device Biometric Sensor</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || !faculty.fingerprintTemplateId}
                  onClick={() => handleFacultyFingerprintVerify("USB")}
                  className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Fingerprint className="w-4 h-4 text-emerald-400" />
                  <span>USB Optical Scanner</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
