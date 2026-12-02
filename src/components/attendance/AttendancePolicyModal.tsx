"use client";

import React, { useState } from "react";
import { ShieldCheck, Sliders, Fingerprint, ScanFace, ClipboardCheck, X, Check } from "lucide-react";
import {
  AttendancePolicyConfig,
  PRESET_DEFINITIONS,
  PolicyPreset,
  resolveMethodsForPreset,
} from "@/lib/attendance-policy";

interface AttendancePolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPolicy: AttendancePolicyConfig;
  scopeLabel?: string;
  onSaved: (updated: AttendancePolicyConfig) => void;
}

export default function AttendancePolicyModal({
  isOpen,
  onClose,
  initialPolicy,
  scopeLabel = "Students & Staff",
  onSaved,
}: AttendancePolicyModalProps) {
  const [draft, setDraft] = useState<AttendancePolicyConfig>(initialPolicy);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const selectPreset = (preset: PolicyPreset) => {
    const fixedMethods = resolveMethodsForPreset(preset, draft.studentMethods);
    setDraft((prev) => ({
      ...prev,
      preset,
      studentMethods: preset === "CUSTOM" ? prev.studentMethods : { ...fixedMethods },
      staffMethods: preset === "CUSTOM" ? prev.staffMethods : { ...fixedMethods },
    }));
  };

  const toggleMethod = (
    target: "studentMethods" | "staffMethods",
    key: "manual" | "fingerprint" | "face"
  ) => {
    setDraft((prev) => {
      const nextGroup = { ...prev[target], [key]: !prev[target][key] };
      if (!nextGroup.manual && !nextGroup.fingerprint && !nextGroup.face) {
        return prev; // Always keep at least 1 option active
      }
      return {
        ...prev,
        preset: "CUSTOM",
        [target]: nextGroup,
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/attendance/policy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policy: draft }),
      });
      const json = (await res.json()) as { success?: boolean; policy?: AttendancePolicyConfig; error?: string };
      if (!res.ok || !json.policy) {
        setError(json.error || "Failed to update attendance policy.");
      } else {
        onSaved(json.policy);
        onClose();
      }
    } catch {
      setError("Network error while saving attendance policy.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto print:hidden">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] overflow-y-auto">
        {/* Top Banner */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white flex items-center justify-between rounded-t-3xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight">
                Attendance Verification Mode &amp; Policy
              </h3>
              <p className="text-[11px] text-emerald-200/80">
                Choose whether attendance is accepted from ANY of the 3 options or restricted to specific option(s) ({scopeLabel}).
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

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {error}
            </div>
          )}

          {/* Preset Selector Cards */}
          <div>
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-2.5">
              1. Quick Policy Selection (Accept Any vs Specific Option Only)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(Object.keys(PRESET_DEFINITIONS) as PolicyPreset[]).map((key) => {
                const def = PRESET_DEFINITIONS[key];
                const isSelected = draft.preset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => selectPreset(key)}
                    className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer relative ${
                      isSelected
                        ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/20 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-xs font-black ${
                          isSelected ? "text-emerald-900" : "text-slate-800"
                        }`}
                      >
                        {def.shortLabel}
                      </span>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">{def.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Per-Portal Fine-Grained Switches */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { field: "studentMethods" as const, title: "Student Attendance Allowed Methods" },
              { field: "staffMethods" as const, title: "Staff Attendance Allowed Methods" },
            ].map((group) => (
              <div
                key={group.field}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5"
              >
                <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>{group.title}</span>
                </div>
                <div className="space-y-2">
                  {[
                    {
                      key: "manual" as const,
                      label: "Manual Marking (P / A / L)",
                      icon: ClipboardCheck,
                      tone: "blue",
                    },
                    {
                      key: "fingerprint" as const,
                      label: "Fingerprint Biometric Scan",
                      icon: Fingerprint,
                      tone: "amber",
                    },
                    {
                      key: "face" as const,
                      label: "Live Camera Face Recognition",
                      icon: ScanFace,
                      tone: "emerald",
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const enabled = draft[group.field][opt.key];
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => toggleMethod(group.field, opt.key)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          enabled
                            ? "bg-white border-emerald-500/60 text-slate-900 shadow-2xs"
                            : "bg-slate-100/70 border-slate-200 text-slate-400"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            className={`w-4 h-4 ${
                              enabled ? "text-emerald-600" : "text-slate-400"
                            }`}
                          />
                          <span>{opt.label}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            enabled
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-500"
                          }`}
                        >
                          {enabled ? "Accepted" : "Blocked"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Advanced Enforcement & Biometric Parameters */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowAdminLeaveOverride}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, allowAdminLeaveOverride: e.target.checked }))
                }
                className="mt-0.5 w-4 h-4 rounded accent-emerald-600"
              />
              <div>
                <div className="font-bold text-slate-800">
                  Allow Admin Leave (L) &amp; Absent (A) Override
                </div>
                <div className="text-[11px] text-slate-500">
                  Lets staff/teachers mark Leave (L) or Absent (A) manually even when Present requires Fingerprint/Face.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoSyncOnLoad}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, autoSyncOnLoad: e.target.checked }))
                }
                className="mt-0.5 w-4 h-4 rounded accent-emerald-600"
              />
              <div>
                <div className="font-bold text-slate-800">
                  Auto-Sync from Admissions &amp; Faculty Registry
                </div>
                <div className="text-[11px] text-slate-500">
                  Automatically registers newly approved admissions and syncs teaching/non-teaching staff rosters.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.requireConcernedFacultyAuth}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    requireConcernedFacultyAuth: e.target.checked,
                  }))
                }
                className="mt-0.5 w-4 h-4 rounded accent-indigo-600"
              />
              <div>
                <div className="font-bold text-slate-800">
                  Require Concerned Faculty ID for Class Attendance
                </div>
                <div className="text-[11px] text-slate-500">
                  Locks Manual A/P/L, Fingerprint &amp; Face class attendance to the assigned teacher&apos;s ID or inline Faculty verification.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowAdminClassOverride}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    allowAdminClassOverride: e.target.checked,
                  }))
                }
                className="mt-0.5 w-4 h-4 rounded accent-indigo-600"
              />
              <div>
                <div className="font-bold text-slate-800">
                  Allow Admin Emergency Override on Teacher Classes
                </div>
                <div className="text-[11px] text-slate-500">
                  Lets Principal/Admin save a teacher&apos;s class register without verifying the teacher&apos;s Faculty ID.
                </div>
              </div>
            </label>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Face Recognition Match Threshold ({Math.round(draft.faceMatchThreshold * 100)}%)
              </label>
              <input
                type="range"
                min={0.72}
                max={0.94}
                step={0.02}
                value={draft.faceMatchThreshold}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    faceMatchThreshold: parseFloat(e.target.value),
                  }))
                }
                className="w-full accent-emerald-600"
              />
              <div className="flex justify-between text-[10px] text-slate-400 font-semibold">
                <span>72% (Relaxed)</span>
                <span>84% (Recommended)</span>
                <span>94% (Strict)</span>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                External USB Fingerprint Bridge URL (Optional)
              </label>
              <input
                type="text"
                value={draft.scannerBridgeUrl}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, scannerBridgeUrl: e.target.value }))
                }
                placeholder="http://localhost:8989"
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-800"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Used alongside browser WebAuthn sensors for USB optical desktop readers.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving Policy..." : "Save Attendance Policy"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
