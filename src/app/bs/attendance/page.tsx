"use client";

import StudentAttendancePortal from "@/components/attendance/StudentAttendancePortal";

export default function BsAttendancePage() {
  return (
    <StudentAttendancePortal
      defaultEducationLevel="BS"
      title="Student Attendance System"
      subtitle="Auto-synced with Approved Admissions — A / P / L Register, Fingerprint Scanner, and Live Face Recognition."
    />
  );
}
