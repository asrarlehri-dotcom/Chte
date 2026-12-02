"use client";

import React from "react";
import { IALPrintFooter } from "@/components/common/IALBranding";
import { AttendanceStatus, VerificationMethod } from "@/lib/attendance-policy";

export interface DailyPrintRow {
  id: string;
  code: string;
  name: string;
  secondary?: string | null;
  status: AttendanceStatus;
  verificationMethod: VerificationMethod;
  checkInTime?: string | null;
  remarks?: string | null;
}

export interface AnalyticsPrintRow {
  id: string;
  code: string;
  name: string;
  secondary?: string | null;
  totalDays: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  percentage: number;
  manualCount: number;
  fingerprintCount: number;
  faceCount: number;
}

interface OfficialAttendancePrintSheetProps {
  subjectType: "STUDENT" | "STAFF";
  reportMode: "DAILY" | "ANALYTICS";
  collegeName: string;
  collegeLogo?: string;
  collegeTagline?: string;
  reportTitle: string;
  scopeSubtitle: string;
  dateLabel: string;
  concernedFacultyName?: string | null;
  concernedFacultyDesignation?: string | null;
  markedByLabel?: string | null;
  dailyRows?: DailyPrintRow[];
  analyticsRows?: AnalyticsPrintRow[];
}

function statusShort(status: AttendanceStatus): string {
  if (status === "PRESENT") return "P";
  if (status === "ABSENT") return "A";
  return "L";
}

function statusPillClasses(status: AttendanceStatus): string {
  if (status === "PRESENT") return "bg-emerald-100 text-emerald-900 border-emerald-400";
  if (status === "ABSENT") return "bg-rose-100 text-rose-900 border-rose-400";
  return "bg-amber-100 text-amber-900 border-amber-400";
}

export default function OfficialAttendancePrintSheet({
  subjectType,
  reportMode,
  collegeName,
  collegeLogo,
  collegeTagline,
  reportTitle,
  scopeSubtitle,
  dateLabel,
  concernedFacultyName,
  concernedFacultyDesignation,
  markedByLabel,
  dailyRows = [],
  analyticsRows = [],
}: OfficialAttendancePrintSheetProps) {
  const presentTotal =
    reportMode === "DAILY"
      ? dailyRows.filter((r) => r.status === "PRESENT").length
      : analyticsRows.reduce((a, b) => a + b.presentCount, 0);
  const absentTotal =
    reportMode === "DAILY"
      ? dailyRows.filter((r) => r.status === "ABSENT").length
      : analyticsRows.reduce((a, b) => a + b.absentCount, 0);
  const leaveTotal =
    reportMode === "DAILY"
      ? dailyRows.filter((r) => r.status === "LEAVE").length
      : analyticsRows.reduce((a, b) => a + b.leaveCount, 0);

  return (
    <div className="official-report-sheet bg-white text-slate-950 p-6 sm:p-8 rounded-2xl border border-slate-300 shadow-sm print:shadow-none print:border-none print:p-0 print:m-0 print:w-full print:max-w-none print:rounded-none font-serif space-y-4 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 border-b-2 border-black pb-3">
        <div className="w-14 shrink-0">
          {collegeLogo && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={collegeLogo} alt="College Emblem" className="w-14 h-14 object-contain" />
          )}
        </div>
        <div className="flex-1 text-center space-y-0.5">
          <div className="text-base sm:text-xl font-black uppercase tracking-wide text-black">
            {collegeName}
          </div>
          {collegeTagline && (
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-700 print:text-black">
              {collegeTagline}
            </div>
          )}
          <div className="text-sm sm:text-base font-black uppercase text-black pt-0.5">
            {reportTitle}
          </div>
          <div className="text-xs font-semibold text-slate-700 print:text-black">
            {scopeSubtitle} • {dateLabel}
          </div>
          {(concernedFacultyName || markedByLabel) && (
            <div className="text-[11px] font-bold text-slate-800 print:text-black pt-0.5">
              {concernedFacultyName
                ? `Concerned Faculty: ${concernedFacultyName}${concernedFacultyDesignation ? ` (${concernedFacultyDesignation})` : ""}`
                : ""}
              {concernedFacultyName && markedByLabel ? " • " : ""}
              {markedByLabel ? `Verified By: ${markedByLabel}` : ""}
            </div>
          )}
        </div>
        <div className="w-20 shrink-0 text-right text-[10px] font-sans font-bold text-slate-600 print:text-black">
          <div>Printed:</div>
          <div>{new Date().toLocaleDateString("en-GB")}</div>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-4 gap-2 text-center font-sans text-xs">
        <div className="border border-slate-300 print:border-black p-2 rounded-lg print:rounded-none">
          <div className="text-[10px] font-bold uppercase text-slate-500 print:text-black">
            {subjectType === "STUDENT" ? "Total Students" : "Total Staff"}
          </div>
          <div className="text-base font-black text-black">
            {reportMode === "DAILY" ? dailyRows.length : analyticsRows.length}
          </div>
        </div>
        <div className="border border-emerald-300 print:border-black p-2 rounded-lg print:rounded-none bg-emerald-50/50 print:bg-white">
          <div className="text-[10px] font-bold uppercase text-emerald-700 print:text-black">
            Present (P)
          </div>
          <div className="text-base font-black text-emerald-900 print:text-black">{presentTotal}</div>
        </div>
        <div className="border border-rose-300 print:border-black p-2 rounded-lg print:rounded-none bg-rose-50/50 print:bg-white">
          <div className="text-[10px] font-bold uppercase text-rose-700 print:text-black">
            Absent (A)
          </div>
          <div className="text-base font-black text-rose-900 print:text-black">{absentTotal}</div>
        </div>
        <div className="border border-amber-300 print:border-black p-2 rounded-lg print:rounded-none bg-amber-50/50 print:bg-white">
          <div className="text-[10px] font-bold uppercase text-amber-700 print:text-black">
            Leave (L)
          </div>
          <div className="text-base font-black text-amber-900 print:text-black">{leaveTotal}</div>
        </div>
      </div>

      {/* Table */}
      {reportMode === "DAILY" ? (
        <table className="w-full border-collapse border border-black text-xs font-sans">
          <thead>
            <tr className="bg-slate-100 print:bg-slate-100">
              <th className="border border-black px-2.5 py-2 text-center w-10">#</th>
              <th className="border border-black px-2.5 py-2 text-left w-36">
                {subjectType === "STUDENT" ? "Roll No" : "Post / BPS"}
              </th>
              <th className="border border-black px-3 py-2 text-left">
                {subjectType === "STUDENT" ? "Student Name" : "Staff / Faculty Name"}
              </th>
              <th className="border border-black px-2.5 py-2 text-center w-20">Status</th>
              <th className="border border-black px-2.5 py-2 text-center w-28">Mode</th>
              <th className="border border-black px-2.5 py-2 text-center w-24">Time</th>
              <th className="border border-black px-2.5 py-2 text-left">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {dailyRows.map((r, idx) => (
              <tr key={r.id} className="even:bg-slate-50/50 print:even:bg-white">
                <td className="border border-black px-2.5 py-1.5 text-center font-semibold">
                  {idx + 1}
                </td>
                <td className="border border-black px-2.5 py-1.5 font-mono text-[11px] font-bold">
                  {r.code}
                </td>
                <td className="border border-black px-3 py-1.5">
                  <div className="font-bold text-black">{r.name}</div>
                  {r.secondary && <div className="text-[10px] text-slate-600">{r.secondary}</div>}
                </td>
                <td className="border border-black px-2.5 py-1.5 text-center">
                  <span
                    className={`inline-block px-2 py-0.5 rounded border text-[11px] font-black ${statusPillClasses(r.status)}`}
                  >
                    {statusShort(r.status)} ({r.status})
                  </span>
                </td>
                <td className="border border-black px-2.5 py-1.5 text-center text-[11px] font-bold">
                  {r.verificationMethod === "FACE"
                    ? "Face Rec."
                    : r.verificationMethod === "FINGERPRINT"
                      ? "Fingerprint"
                      : "Manual"}
                </td>
                <td className="border border-black px-2.5 py-1.5 text-center text-[11px]">
                  {r.checkInTime || "—"}
                </td>
                <td className="border border-black px-2.5 py-1.5 text-[11px]">
                  {r.remarks || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse border border-black text-xs font-sans">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-black px-2 py-2 text-center w-10">#</th>
              <th className="border border-black px-2.5 py-2 text-left">
                {subjectType === "STUDENT" ? "Roll No" : "Post / Scale"}
              </th>
              <th className="border border-black px-3 py-2 text-left">Name</th>
              <th className="border border-black px-2 py-2 text-center">Days</th>
              <th className="border border-black px-2 py-2 text-center">P</th>
              <th className="border border-black px-2 py-2 text-center">A</th>
              <th className="border border-black px-2 py-2 text-center">L</th>
              <th className="border border-black px-2 py-2 text-center">%</th>
              <th className="border border-black px-2 py-2 text-center">Manual / FP / Face</th>
            </tr>
          </thead>
          <tbody>
            {analyticsRows.map((r, idx) => (
              <tr key={r.id}>
                <td className="border border-black px-2 py-1.5 text-center font-semibold">
                  {idx + 1}
                </td>
                <td className="border border-black px-2.5 py-1.5 font-mono text-[11px] font-bold">
                  {r.code}
                </td>
                <td className="border border-black px-3 py-1.5">
                  <div className="font-bold text-black">{r.name}</div>
                  {r.secondary && <div className="text-[10px] text-slate-600">{r.secondary}</div>}
                </td>
                <td className="border border-black px-2 py-1.5 text-center font-bold">
                  {r.totalDays}
                </td>
                <td className="border border-black px-2 py-1.5 text-center font-bold text-emerald-800 print:text-black">
                  {r.presentCount}
                </td>
                <td className="border border-black px-2 py-1.5 text-center font-bold text-rose-800 print:text-black">
                  {r.absentCount}
                </td>
                <td className="border border-black px-2 py-1.5 text-center font-bold text-amber-800 print:text-black">
                  {r.leaveCount}
                </td>
                <td
                  className={`border border-black px-2 py-1.5 text-center font-black ${
                    r.totalDays > 0 && r.percentage < 75
                      ? "text-rose-700 underline"
                      : "text-black"
                  }`}
                >
                  {r.percentage}%
                </td>
                <td className="border border-black px-2 py-1.5 text-center text-[11px] font-mono">
                  {r.manualCount} / {r.fingerprintCount} / {r.faceCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Official Signatures */}
      <div className="grid grid-cols-3 gap-8 pt-10 text-center text-xs">
        <div className="space-y-1">
          <div className="border-b border-black h-6 w-4/5 mx-auto" />
          <div className="font-bold text-black">
            {subjectType === "STUDENT"
              ? concernedFacultyName
                ? `Concerned Faculty: ${concernedFacultyName}`
                : "Class In-Charge / Lecturer"
              : "Establishment / Admin Clerk"}
          </div>
        </div>
        <div className="space-y-1">
          <div className="border-b border-black h-6 w-4/5 mx-auto" />
          <div className="font-bold text-black">HOD / Coordinator</div>
        </div>
        <div className="space-y-1">
          <div className="border-b border-black h-6 w-4/5 mx-auto" />
          <div className="font-bold text-black">Principal &amp; Official Seal</div>
        </div>
      </div>

      <IALPrintFooter className="mt-4 pt-2" />
    </div>
  );
}
