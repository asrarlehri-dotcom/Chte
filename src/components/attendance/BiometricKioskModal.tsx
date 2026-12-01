"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Camera,
  Fingerprint,
  ScanFace,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  X,
  RefreshCw,
  Upload,
  Trash2,
  Sparkles,
} from "lucide-react";
import { extractFaceDescriptorFromSource, findBestFaceMatch } from "@/lib/face-biometrics";
import {
  isWebAuthnBiometricAvailable,
  registerFingerprintCredential,
  scanExternalUsbFingerprint,
  verifyFingerprintAssertion,
} from "@/lib/fingerprint-biometrics";
import { AttendancePolicyConfig } from "@/lib/attendance-policy";

export interface BiometricRosterSubject {
  id: string;
  name: string;
  code: string; // Roll No for Student, Designation / P# for Staff
  subtitle?: string | null;
  profilePhoto?: string | null;
  hasFace: boolean;
  faceDescriptor?: number[] | null;
  hasFingerprint: boolean;
  webauthnCredentialId?: string | null;
  fingerprintTemplateId?: string | null;
  status: "PRESENT" | "ABSENT" | "LEAVE";
  isMarked: boolean;
}

interface BiometricKioskModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjectType: "STUDENT" | "STAFF";
  initialTab?: "FACE" | "FINGERPRINT" | "ENROLL";
  initialSubjectId?: string;
  roster: BiometricRosterSubject[];
  policy: AttendancePolicyConfig;
  onVerifiedCheckIn: (params: {
    subjectId: string;
    method: "FACE" | "FINGERPRINT";
    confidenceScore?: number;
  }) => Promise<{ ok: boolean; error?: string; time?: string }>;
  onBiometricsUpdated: () => Promise<void>;
}

export default function BiometricKioskModal({
  isOpen,
  onClose,
  subjectType,
  initialTab = "FACE",
  initialSubjectId = "",
  roster,
  policy,
  onVerifiedCheckIn,
  onBiometricsUpdated,
}: BiometricKioskModalProps) {
  const [tab, setTab] = useState<"FACE" | "FINGERPRINT" | "ENROLL">(initialTab);
  const [selectedSubjectId, setSelectedSubjectId] = useState(
    initialSubjectId || roster[0]?.id || ""
  );
  const [targetFilterId, setTargetFilterId] = useState<string>("ANY");

  // Camera & Face scan states
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [autoKioskScan, setAutoKioskScan] = useState(false);
  const [scanningFace, setScanningFace] = useState(false);
  const [lastScanResult, setLastScanResult] = useState<{
    ok: boolean;
    message: string;
    confidence?: number;
    time?: string;
  } | null>(null);

  // Fingerprint states
  const [webAuthnStatus, setWebAuthnStatus] = useState({ supported: false, platformSensor: false });
  const [scanningFp, setScanningFp] = useState(false);
  const [usbTemplateInput, setUsbTemplateInput] = useState("");

  // Enrollment states
  const [enrolling, setEnrolling] = useState(false);
  const [batchSyncingPhotos, setBatchSyncingPhotos] = useState(false);

  // Live check-in feed
  const [checkInFeed, setCheckInFeed] = useState<
    Array<{ id: string; name: string; code: string; method: string; time: string; confidence?: number }>
  >([]);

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
      setCameraReady(false);
      setCameraError("Browser camera access requires HTTPS or localhost with webcam permissions.");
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
      setCameraError("");
      setCameraReady(true);
    } catch (err) {
      setCameraReady(false);
      setCameraError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}`
          : "Unable to access camera. Allow webcam permission and try again."
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    void isWebAuthnBiometricAvailable().then((info) => {
      if (active) setWebAuthnStatus(info);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    if (tab === "FACE" || tab === "ENROLL") {
      const timer = setTimeout(() => {
        void startCamera();
      }, 0);
      return () => {
        clearTimeout(timer);
        stopCamera();
      };
    }
    stopCamera();
    return () => {
      stopCamera();
    };
  }, [isOpen, tab, startCamera, stopCamera]);

  const handleFaceVerifyOnce = useCallback(async () => {
    if (!videoRef.current || !cameraReady || scanningFace) return;
    setScanningFace(true);
    try {
      const extracted = await extractFaceDescriptorFromSource(videoRef.current);
      if (!extracted.ok || !extracted.descriptor) {
        setLastScanResult({
          ok: false,
          message: extracted.error || "Unable to read face.",
        });
        return;
      }

      const enrolledCandidates = roster
        .filter((r) => r.hasFace && Array.isArray(r.faceDescriptor) && r.faceDescriptor.length > 0)
        .filter((r) => targetFilterId === "ANY" || r.id === targetFilterId)
        .map((r) => ({
          subjectId: r.id,
          name: r.name,
          code: r.code,
          descriptor: r.faceDescriptor!,
        }));

      const match = findBestFaceMatch(
        extracted.descriptor,
        enrolledCandidates,
        policy.faceMatchThreshold
      );

      if (!match.matched || !match.subjectId) {
        setLastScanResult({
          ok: false,
          confidence: match.confidence,
          message: match.reason || "No enrolled face match found.",
        });
        return;
      }

      // Prevent redundant API spamming in continuous kiosk mode if already marked PRESENT via FACE
      const matchedRow = roster.find((r) => r.id === match.subjectId);
      if (autoKioskScan && matchedRow?.isMarked && matchedRow.status === "PRESENT") {
        setLastScanResult({
          ok: true,
          confidence: match.confidence,
          message: `${match.name} (${match.code}) is already marked PRESENT today.`,
        });
        return;
      }

      const saved = await onVerifiedCheckIn({
        subjectId: match.subjectId,
        method: "FACE",
        confidenceScore: match.confidence,
      });

      if (saved.ok) {
        setLastScanResult({
          ok: true,
          confidence: match.confidence,
          time: saved.time,
          message: `Verified via Face Recognition: ${match.name} (${match.code}) — Marked PRESENT`,
        });
        setCheckInFeed((prev) => [
          {
            id: `${match.subjectId}-${Date.now()}`,
            name: match.name || "",
            code: match.code || "",
            method: "FACE",
            time: saved.time || new Date().toLocaleTimeString(),
            confidence: match.confidence,
          },
          ...prev.slice(0, 14),
        ]);
      } else {
        setLastScanResult({
          ok: false,
          confidence: match.confidence,
          message: saved.error || "Check-in blocked by Attendance Policy.",
        });
      }
    } finally {
      setScanningFace(false);
    }
  }, [
    cameraReady,
    scanningFace,
    roster,
    targetFilterId,
    policy.faceMatchThreshold,
    autoKioskScan,
    onVerifiedCheckIn,
  ]);

  useEffect(() => {
    if (!isOpen || tab !== "FACE" || !autoKioskScan || !cameraReady) return;
    const timer = setInterval(() => {
      handleFaceVerifyOnce();
    }, 1800);
    return () => clearInterval(timer);
  }, [isOpen, tab, autoKioskScan, cameraReady, handleFaceVerifyOnce]);

  const handleFingerprintSensorScan = async (source: "WEBAUTHN" | "USB") => {
    setScanningFp(true);
    setLastScanResult(null);
    try {
      const pool = roster
        .filter((r) => targetFilterId === "ANY" || r.id === targetFilterId)
        .map((r) => ({
          subjectId: r.id,
          name: r.name,
          code: r.code,
          credentialId: r.webauthnCredentialId,
          fingerprintTemplateId: r.fingerprintTemplateId,
        }));

      const verifyRes =
        source === "WEBAUTHN"
          ? await verifyFingerprintAssertion(pool)
          : await scanExternalUsbFingerprint(policy.scannerBridgeUrl, pool);

      if (!verifyRes.ok || !verifyRes.subjectId) {
        setLastScanResult({
          ok: false,
          message: verifyRes.error || "Fingerprint verification failed.",
        });
        return;
      }

      const saved = await onVerifiedCheckIn({
        subjectId: verifyRes.subjectId,
        method: "FINGERPRINT",
        confidenceScore: 100,
      });

      if (saved.ok) {
        setLastScanResult({
          ok: true,
          confidence: 100,
          time: saved.time,
          message: `Verified via Fingerprint (${source}): ${verifyRes.name} (${verifyRes.code}) — Marked PRESENT`,
        });
        setCheckInFeed((prev) => [
          {
            id: `${verifyRes.subjectId}-${Date.now()}`,
            name: verifyRes.name || "",
            code: verifyRes.code || "",
            method: "FINGERPRINT",
            time: saved.time || new Date().toLocaleTimeString(),
            confidence: 100,
          },
          ...prev.slice(0, 14),
        ]);
      } else {
        setLastScanResult({
          ok: false,
          message: saved.error || "Check-in blocked by Attendance Policy.",
        });
      }
    } finally {
      setScanningFp(false);
    }
  };

  const selectedPerson = roster.find((r) => r.id === selectedSubjectId) || roster[0] || null;

  const saveFaceEnrollment = async (source: HTMLVideoElement | string) => {
    if (!selectedPerson) return;
    setEnrolling(true);
    setLastScanResult(null);
    try {
      const extracted = await extractFaceDescriptorFromSource(source);
      if (!extracted.ok || !extracted.descriptor) {
        setLastScanResult({ ok: false, message: extracted.error || "Face capture failed." });
        return;
      }
      const res = await fetch("/api/attendance/biometrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectType,
          subjectId: selectedPerson.id,
          faceDescriptor: extracted.descriptor,
          facePhotoUrl: extracted.previewDataUrl,
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        setLastScanResult({ ok: false, message: err.error || "Failed to save face template." });
        return;
      }
      await onBiometricsUpdated();
      setLastScanResult({
        ok: true,
        message: `Face Biometric enrolled cleanly for ${selectedPerson.name} (${extracted.detectionSource === "NATIVE_FACE_DETECTOR" ? "Native Face Box" : "Geometric ROI"}).`,
      });
    } finally {
      setEnrolling(false);
    }
  };

  const handleUploadFaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        saveFaceEnrollment(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleBatchEnrollFromSavedPhotos = async () => {
    const candidates = roster.filter((r) => Boolean(r.profilePhoto) && !r.hasFace);
    if (candidates.length === 0) {
      setLastScanResult({
        ok: false,
        message: "All members with profile photos are already face-enrolled, or no profile photos were found.",
      });
      return;
    }
    setBatchSyncingPhotos(true);
    let enrolledCount = 0;
    let skippedCount = 0;

    for (const person of candidates) {
      if (!person.profilePhoto) continue;
      const ext = await extractFaceDescriptorFromSource(person.profilePhoto);
      if (ext.ok && ext.descriptor) {
        const res = await fetch("/api/attendance/biometrics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectType,
            subjectId: person.id,
            faceDescriptor: ext.descriptor,
            facePhotoUrl: ext.previewDataUrl || person.profilePhoto,
          }),
        });
        if (res.ok) enrolledCount++;
        else skippedCount++;
      } else {
        skippedCount++;
      }
    }

    await onBiometricsUpdated();
    setBatchSyncingPhotos(false);
    setLastScanResult({
      ok: enrolledCount > 0,
      message: `Synced Face Biometrics from saved photos: ${enrolledCount} enrolled${skippedCount > 0 ? `, ${skippedCount} skipped (no clear face)` : ""}.`,
    });
  };

  const handleEnrollWebAuthnFingerprint = async () => {
    if (!selectedPerson) return;
    setEnrolling(true);
    setLastScanResult(null);
    try {
      const reg = await registerFingerprintCredential({
        subjectId: selectedPerson.id,
        subjectName: selectedPerson.name,
        subjectCode: selectedPerson.code,
      });
      if (!reg.ok || !reg.credentialId) {
        setLastScanResult({ ok: false, message: reg.error || "Fingerprint enrollment failed." });
        return;
      }
      const res = await fetch("/api/attendance/biometrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectType,
          subjectId: selectedPerson.id,
          webauthnCredentialId: reg.credentialId,
          webauthnPublicKey: reg.publicKey,
        }),
      });
      if (res.ok) {
        await onBiometricsUpdated();
        setLastScanResult({
          ok: true,
          message: `Fingerprint credential registered cleanly for ${selectedPerson.name}!`,
        });
      }
    } finally {
      setEnrolling(false);
    }
  };

  const handleSaveUsbTemplateId = async () => {
    if (!selectedPerson) return;
    setEnrolling(true);
    try {
      const res = await fetch("/api/attendance/biometrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectType,
          subjectId: selectedPerson.id,
          fingerprintTemplateId: usbTemplateInput.trim(),
        }),
      });
      if (res.ok) {
        await onBiometricsUpdated();
        setLastScanResult({
          ok: true,
          message: `USB Scanner Template ID updated for ${selectedPerson.name}.`,
        });
      }
    } finally {
      setEnrolling(false);
    }
  };

  const handleClearBiometric = async (mode: "face" | "fingerprint") => {
    if (!selectedPerson) return;
    await fetch(
      `/api/attendance/biometrics?subjectType=${subjectType}&subjectId=${selectedPerson.id}&mode=${mode}`,
      { method: "DELETE" }
    );
    await onBiometricsUpdated();
    setLastScanResult({
      ok: true,
      message: `Cleared ${mode} biometric record for ${selectedPerson.name}.`,
    });
  };

  if (!isOpen) return null;

  const faceEnrolledCount = roster.filter((r) => r.hasFace).length;
  const fpEnrolledCount = roster.filter((r) => r.hasFingerprint).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto print:hidden">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between rounded-t-3xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              {tab === "FACE" ? (
                <ScanFace className="w-5 h-5" />
              ) : tab === "FINGERPRINT" ? (
                <Fingerprint className="w-5 h-5" />
              ) : (
                <UserCheck className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-black">
                {subjectType === "STUDENT" ? "Student" : "Staff"} Biometric Verification &amp; Enrollment Kiosk
              </h3>
              <p className="text-[11px] text-slate-300">
                Face Enrolled: <strong>{faceEnrolledCount}/{roster.length}</strong> • Fingerprint Enrolled:{" "}
                <strong>{fpEnrolledCount}/{roster.length}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-6 pt-3 gap-2 flex-wrap">
          {[
            { id: "FACE" as const, label: "Face Recognition Kiosk", icon: ScanFace },
            { id: "FINGERPRINT" as const, label: "Fingerprint Scanner", icon: Fingerprint },
            { id: "ENROLL" as const, label: "Enroll / Sync Biometrics", icon: UserCheck },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setAutoKioskScan(false);
                  setLastScanResult(null);
                }}
                className={`px-4 py-2.5 text-xs font-black rounded-t-xl border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
                  active
                    ? "bg-white border-b-indigo-600 text-indigo-700 shadow-2xs"
                    : "border-b-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-5">
          {lastScanResult && (
            <div
              className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
                lastScanResult.ok
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              <div className="flex items-center gap-2">
                {lastScanResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{lastScanResult.message}</span>
              </div>
              {typeof lastScanResult.confidence === "number" && (
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-mono text-[11px] shrink-0">
                  {lastScanResult.confidence}%
                </span>
              )}
            </div>
          )}

          {/* TAB 1: LIVE FACE RECOGNITION SCANNER */}
          {tab === "FACE" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-3">
                <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] border-2 border-slate-800 shadow-lg flex items-center justify-center">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                  {/* Oval Framing Guide */}
                  {cameraReady && (
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                      <div
                        className={`w-48 h-64 rounded-full border-4 transition-colors duration-300 ${
                          scanningFace
                            ? "border-amber-400 animate-pulse shadow-[0_0_25px_rgba(251,191,36,0.5)]"
                            : lastScanResult?.ok
                              ? "border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.6)]"
                              : "border-cyan-400/80 shadow-[0_0_20px_rgba(34,211,238,0.35)]"
                        }`}
                      />
                      <span className="mt-3 px-3 py-1 rounded-full bg-slate-950/75 text-white text-[11px] font-bold">
                        {autoKioskScan
                          ? "Live Auto-Kiosk Active — Look Inside Oval"
                          : "Align face cleanly inside oval guide"}
                      </span>
                    </div>
                  )}
                  {cameraError && (
                    <div className="absolute inset-0 bg-slate-950/90 p-6 flex flex-col items-center justify-center text-center text-rose-300 text-xs space-y-3">
                      <Camera className="w-8 h-8 text-rose-400" />
                      <p className="max-w-xs font-semibold">{cameraError}</p>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer"
                      >
                        Retry Camera
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleFaceVerifyOnce}
                      disabled={!cameraReady || scanningFace || faceEnrolledCount === 0}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <ScanFace className="w-4 h-4" />
                      <span>{scanningFace ? "Scanning..." : "Scan & Mark Present"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAutoKioskScan((v) => !v)}
                      disabled={!cameraReady || faceEnrolledCount === 0}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                        autoKioskScan
                          ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                          : "bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200"
                      }`}
                    >
                      {autoKioskScan ? "⏸ Stop Auto-Kiosk" : "▶ Continuous Kiosk Mode"}
                    </button>
                  </div>

                  <select
                    value={targetFilterId}
                    onChange={(e) => setTargetFilterId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 max-w-[210px]"
                  >
                    <option value="ANY">Auto-Identify Any Enrolled ({faceEnrolledCount})</option>
                    {roster
                      .filter((r) => r.hasFace)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Verify: {r.name} ({r.code})
                        </option>
                      ))}
                  </select>
                </div>

                {faceEnrolledCount === 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                    No {subjectType.toLowerCase()}s have enrolled faces yet. Switch to the{" "}
                    <button
                      type="button"
                      onClick={() => setTab("ENROLL")}
                      className="underline font-black cursor-pointer"
                    >
                      Enroll / Sync Biometrics
                    </button>{" "}
                    tab to capture or extract faces from saved photos.
                  </div>
                )}
              </div>

              {/* Right Column: Live Activity Feed */}
              <div className="lg:col-span-5 bg-slate-50 rounded-2xl border border-slate-200 p-4 flex flex-col justify-between space-y-3">
                <div>
                  <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider mb-2">
                    Verified Biometric Check-In Log
                  </h4>
                  {checkInFeed.length === 0 ? (
                    <div className="text-center py-10 text-xs text-slate-400">
                      Successful Face &amp; Fingerprint check-ins appear here immediately.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {checkInFeed.map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between text-xs shadow-2xs"
                        >
                          <div>
                            <div className="font-bold text-slate-900">{item.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{item.code}</div>
                          </div>
                          <div className="text-right">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                              {item.method} {item.confidence ? `${item.confidence}%` : ""}
                            </span>
                            <div className="text-[10px] text-slate-400 mt-0.5">{item.time}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-500 border-t border-slate-200 pt-2.5">
                  Match Threshold: <strong>{Math.round(policy.faceMatchThreshold * 100)}%</strong> • Strict blank/non-face frame guard active.
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: FINGERPRINT SCANNER */}
          {tab === "FINGERPRINT" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <Fingerprint className="w-7 h-7" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-900">
                      Device Fingerprint / FIDO2 Sensor
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {webAuthnStatus.supported
                        ? webAuthnStatus.platformSensor
                          ? "Platform fingerprint / Windows Hello sensor detected & ready."
                          : "WebAuthn ready for USB FIDO2 fingerprint keys / phone biometrics."
                        : "WebAuthn requires HTTPS or localhost."}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                    Verification Scope
                  </label>
                  <select
                    value={targetFilterId}
                    onChange={(e) => setTargetFilterId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800"
                  >
                    <option value="ANY">Any Enrolled Profile ({fpEnrolledCount})</option>
                    {roster
                      .filter((r) => r.hasFingerprint)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Verify: {r.name} ({r.code})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleFingerprintSensorScan("WEBAUTHN")}
                    disabled={scanningFp || fpEnrolledCount === 0}
                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Fingerprint className="w-4 h-4" />
                    <span>
                      {scanningFp ? "Waiting for Finger..." : "Scan via WebAuthn Biometric Sensor"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleFingerprintSensorScan("USB")}
                    disabled={scanningFp || !policy.scannerBridgeUrl}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <span>🔌 Scan External USB Reader ({policy.scannerBridgeUrl})</span>
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Recent Biometric Check-Ins
                </h4>
                {checkInFeed.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    Place an enrolled finger on your scanner to verify and mark Present automatically.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {checkInFeed.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{item.name}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{item.code}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                          {item.method} • {item.time}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ENROLLMENT & PHOTO AUTO-SYNC */}
          {tab === "ENROLL" && (
            <div className="space-y-4">
              {/* Batch Photo Sync Banner */}
              <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-indigo-900">
                  <strong className="font-black flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    <span>Auto-Extract Face Biometrics from Saved Admission / Faculty Photos</span>
                  </strong>
                  <span className="text-[11px] text-indigo-700">
                    Automatically converts uploaded profile pictures into Face Recognition vectors.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleBatchEnrollFromSavedPhotos}
                  disabled={batchSyncingPhotos}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${batchSyncingPhotos ? "animate-spin" : ""}`} />
                  <span>
                    {batchSyncingPhotos ? "Extracting Faces..." : "Sync All Profile Photos"}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Target Person Selector + Camera */}
                <div className="lg:col-span-6 space-y-3">
                  <div>
                    <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                      Select {subjectType === "STUDENT" ? "Student" : "Staff Member"} to Enroll
                    </label>
                    <select
                      value={selectedPerson?.id || ""}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedSubjectId(nextId);
                        const match = roster.find((r) => r.id === nextId);
                        setUsbTemplateInput(match?.fingerprintTemplateId || "");
                        setLastScanResult(null);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
                    >
                      {roster.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.code}) — {r.hasFace ? "Face ✓" : "No Face"} /{" "}
                          {r.hasFingerprint ? "FP ✓" : "No FP"}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] border border-slate-800 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      muted
                      playsInline
                      className="w-full h-full object-cover transform -scale-x-100"
                    />
                    {cameraReady && (
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-40 h-52 rounded-full border-2 border-dashed border-cyan-400/90" />
                      </div>
                    )}
                    {cameraError && (
                      <div className="absolute inset-0 bg-slate-950/90 p-4 flex items-center justify-center text-center text-xs text-rose-300">
                        {cameraError}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Face & Fingerprint Controls for Selected Person */}
                {selectedPerson && (
                  <div className="lg:col-span-6 space-y-4">
                    {/* Person Preview Card */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                      {selectedPerson.profilePhoto ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={selectedPerson.profilePhoto}
                          alt={selectedPerson.name}
                          className="w-12 h-12 rounded-xl object-cover border border-slate-300 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-800 text-white font-black text-sm flex items-center justify-center shrink-0">
                          {selectedPerson.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black text-slate-900 truncate">
                          {selectedPerson.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">
                          {selectedPerson.code}
                          {selectedPerson.subtitle ? ` • ${selectedPerson.subtitle}` : ""}
                        </div>
                      </div>
                    </div>

                    {/* Face Actions */}
                    <div className="p-4 rounded-2xl border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <ScanFace className="w-4 h-4 text-emerald-600" />
                          <span>Face Recognition Enrollment</span>
                        </span>
                        {selectedPerson.hasFace && (
                          <button
                            type="button"
                            onClick={() => handleClearBiometric("face")}
                            className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Reset
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => videoRef.current && saveFaceEnrollment(videoRef.current)}
                          disabled={!cameraReady || enrolling}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                        >
                          {enrolling ? "Saving..." : "📸 Capture from Camera"}
                        </button>
                        <label className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-300 flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Photo</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handleUploadFaceFile}
                          />
                        </label>
                        {selectedPerson.profilePhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              selectedPerson.profilePhoto &&
                              saveFaceEnrollment(selectedPerson.profilePhoto)
                            }
                            disabled={enrolling}
                            className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold cursor-pointer"
                          >
                            Use Saved Profile Photo
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Fingerprint Actions */}
                    <div className="p-4 rounded-2xl border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                          <Fingerprint className="w-4 h-4 text-amber-600" />
                          <span>Fingerprint Enrollment</span>
                        </span>
                        {selectedPerson.hasFingerprint && (
                          <button
                            type="button"
                            onClick={() => handleClearBiometric("fingerprint")}
                            className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Reset
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleEnrollWebAuthnFingerprint}
                        disabled={enrolling || !webAuthnStatus.supported}
                        className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                      >
                        🖐️ Register Device Fingerprint Sensor (WebAuthn)
                      </button>

                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={usbTemplateInput}
                          onChange={(e) => setUsbTemplateInput(e.target.value)}
                          placeholder="External USB Scanner ID / Template Tag"
                          className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleSaveUsbTemplateId}
                          disabled={enrolling}
                          className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
                        >
                          Bind ID
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
