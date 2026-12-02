"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Building2,
  BedDouble,
  Users,
  Receipt,
  ClipboardList,
  Printer,
  Plus,
  Search,
  RefreshCw,
  ArrowRightLeft,
  LogOut,
  CheckCircle2,
  Wrench,
  UserPlus,
  Download,
  Edit,
  Trash2,
  X,
  FileText,
} from "lucide-react";
import { PortalPageHeader } from "@/components/common/PortalPageHeader";
import { IALPrintFooter } from "@/components/common/IALBranding";
import { useSettings } from "@/lib/useSettings";

interface HostelItem {
  id: string;
  name: string;
  code: string;
  genderType: string;
  wardenName: string | null;
  wardenPhone: string | null;
  wardenFacultyId: string | null;
  wardenFaculty?: { id: string; designation: string | null; user?: { name: string } | null } | null;
  address: string | null;
  totalFloors: number;
  defaultMonthlyRent: number;
  defaultMessFee: number;
  securityDeposit: number;
  roomCount: number;
  totalCapacity: number;
  occupiedBeds: number;
  vacantBeds: number;
}

interface RoomOccupant {
  id: string;
  bedNumber: string | null;
  student: {
    id: string;
    rollNumber: string;
    user?: { name: string } | null;
    program?: { name: string } | null;
  };
}

interface HostelRoomItem {
  id: string;
  hostelId: string;
  roomNumber: string;
  floor: string;
  roomType: string;
  capacity: number;
  occupiedBeds: number;
  vacantBeds: number;
  monthlyRent: number | null;
  facilities: string | null;
  status: string;
  hostel: { id: string; name: string; code: string; defaultMonthlyRent: number };
  allotments: RoomOccupant[];
}

interface HostelAllotmentItem {
  id: string;
  allotmentNo: string;
  hostelId: string;
  roomId: string;
  studentId: string;
  bedNumber: string | null;
  allotmentDate: string;
  vacateDate: string | null;
  status: string;
  monthlyRent: number;
  messSubscribed: boolean;
  monthlyMessFee: number;
  securityDeposit: number;
  depositPaid: boolean;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  homeDistrict: string | null;
  remarks: string | null;
  unpaidAmount: number;
  hostel: { id: string; name: string; code: string; genderType: string };
  room: { id: string; roomNumber: string; floor: string; roomType: string };
  student: {
    id: string;
    rollNumber: string;
    fatherName: string | null;
    contactNumber: string | null;
    user?: { name: string; email: string } | null;
    program?: { name: string } | null;
  };
}

interface HostelFeeItem {
  id: string;
  allotmentId: string;
  studentId: string;
  month: string;
  roomRent: number;
  messCharges: number;
  utilityCharges: number;
  fineAmount: number;
  totalAmount: number;
  dueDate: string;
  status: string;
  paidAt: string | null;
  receiptNo: string | null;
  feeId: string | null;
  student: { rollNumber: string; user?: { name: string } | null };
  allotment: {
    allotmentNo: string;
    hostel: { name: string; code: string };
    room: { roomNumber: string };
  };
}

interface HostelVisitorItem {
  id: string;
  visitorName: string;
  relation: string | null;
  visitorCnic: string | null;
  visitorPhone: string | null;
  purpose: string | null;
  visitDate: string;
  checkInTime: string;
  checkOutTime: string | null;
  allotment: {
    allotmentNo: string;
    hostel: { name: string; code: string };
    room: { roomNumber: string };
    student: { rollNumber: string; user?: { name: string } | null };
  };
}

interface HostelComplaintItem {
  id: string;
  hostelId: string;
  roomId: string | null;
  category: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
  hostel: { name: string; code: string };
  room?: { roomNumber: string } | null;
  student?: { rollNumber: string; user?: { name: string } | null } | null;
}

interface StudentDirOption {
  id: string;
  rollNumber: string;
  name: string;
  fatherName: string | null;
  contactNumber: string | null;
  programName: string;
}

interface FacultyOption {
  id: string;
  name: string;
  designation: string | null;
  contactNumber: string | null;
}

function fmtDate(val?: string | null): string {
  if (!val) return "—";
  try {
    return new Date(val).toLocaleDateString("en-GB");
  } catch {
    return "—";
  }
}

export default function HostelPortal() {
  const { collegeName, collegeLogo, collegeTagline } = useSettings();
  const [activeTab, setActiveTab] = useState<
    "ROOMS" | "ALLOTMENTS" | "FEES" | "OPERATIONS" | "PRINT"
  >("ROOMS");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | ""; text: string }>({
    type: "",
    text: "",
  });

  // Data collections
  const [hostels, setHostels] = useState<HostelItem[]>([]);
  const [rooms, setRooms] = useState<HostelRoomItem[]>([]);
  const [allotments, setAllotments] = useState<HostelAllotmentItem[]>([]);
  const [fees, setFees] = useState<HostelFeeItem[]>([]);
  const [visitors, setVisitors] = useState<HostelVisitorItem[]>([]);
  const [complaints, setComplaints] = useState<HostelComplaintItem[]>([]);
  const [students, setStudents] = useState<StudentDirOption[]>([]);
  const [facultyList, setFacultyList] = useState<FacultyOption[]>([]);

  // Filters
  const [selectedHostelId, setSelectedHostelId] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [allotmentStatusFilter, setAllotmentStatusFilter] = useState("ACTIVE");
  const [feeMonthFilter, setFeeMonthFilter] = useState("ALL");

  // Print Mode
  const [printMode, setPrintMode] = useState<"OCCUPANCY" | "FEES" | "SLIP">("OCCUPANCY");
  const [printAllotment, setPrintAllotment] = useState<HostelAllotmentItem | null>(null);

  // Hostel Building Modal
  const [hostelModalOpen, setHostelModalOpen] = useState(false);
  const [hostelForm, setHostelForm] = useState({
    id: "",
    name: "",
    code: "",
    genderType: "MALE",
    wardenFacultyId: "",
    wardenName: "",
    wardenPhone: "",
    totalFloors: "2",
    defaultMonthlyRent: "3000",
    defaultMessFee: "6500",
    securityDeposit: "5000",
    address: "",
  });

  // Room Modal (Single or Batch)
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [roomBatchMode, setRoomBatchMode] = useState(false);
  const [roomForm, setRoomForm] = useState({
    id: "",
    hostelId: "",
    roomNumber: "",
    floor: "Ground Floor",
    roomType: "TRIPLE",
    capacity: "3",
    monthlyRent: "",
    facilities: "Bed, Study Table, Fan, Wardrobe",
    status: "AVAILABLE",
    prefix: "",
    startNo: "101",
    count: "5",
  });

  // Allot Modal
  const [allotModalOpen, setAllotModalOpen] = useState(false);
  const [allotForm, setAllotForm] = useState({
    studentId: "",
    hostelId: "",
    roomId: "",
    bedNumber: "",
    monthlyRent: "3000",
    messSubscribed: true,
    monthlyMessFee: "6500",
    securityDeposit: "5000",
    depositPaid: true,
    emergencyContactName: "",
    emergencyContactPhone: "",
    homeDistrict: "",
  });

  // Transfer Room Modal
  const [transferTarget, setTransferTarget] = useState<HostelAllotmentItem | null>(null);
  const [transferRoomId, setTransferRoomId] = useState("");
  const [transferBed, setTransferBed] = useState("");

  // Fee Generation Modal
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billMonth, setBillMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [billDueDate, setBillDueDate] = useState(() => {
    const d = new Date();
    d.setDate(10);
    return d.toISOString().split("T")[0];
  });
  const [billHostelId, setBillHostelId] = useState("ALL");
  const [billUtilities, setBillUtilities] = useState("0");
  const [billCreateChallan, setBillCreateChallan] = useState(true);

  // Visitor Modal
  const [visitorModalOpen, setVisitorModalOpen] = useState(false);
  const [visitorForm, setVisitorForm] = useState({
    allotmentId: "",
    visitorName: "",
    relation: "",
    visitorCnic: "",
    visitorPhone: "",
    purpose: "",
  });

  // Complaint Modal
  const [complaintModalOpen, setComplaintModalOpen] = useState(false);
  const [complaintForm, setComplaintForm] = useState({
    hostelId: "",
    roomId: "",
    studentId: "",
    category: "MAINTENANCE",
    title: "",
    description: "",
    priority: "MEDIUM",
  });

  const loadHostel = useCallback(async (doSync = false) => {
    if (doSync) setSyncing(true);
    else setLoading(true);
    try {
      const res = await fetch(`/api/hostel${doSync ? "?sync=true" : ""}`);
      const json = (await res.json()) as {
        hostels?: HostelItem[];
        rooms?: HostelRoomItem[];
        allotments?: HostelAllotmentItem[];
        fees?: HostelFeeItem[];
        visitors?: HostelVisitorItem[];
        complaints?: HostelComplaintItem[];
        students?: StudentDirOption[];
        facultyList?: FacultyOption[];
        canManage?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to load Hostel portal." });
        return;
      }
      setHostels(Array.isArray(json.hostels) ? json.hostels : []);
      setRooms(Array.isArray(json.rooms) ? json.rooms : []);
      setAllotments(Array.isArray(json.allotments) ? json.allotments : []);
      setFees(Array.isArray(json.fees) ? json.fees : []);
      setVisitors(Array.isArray(json.visitors) ? json.visitors : []);
      setComplaints(Array.isArray(json.complaints) ? json.complaints : []);
      setStudents(Array.isArray(json.students) ? json.students : []);
      setFacultyList(Array.isArray(json.facultyList) ? json.facultyList : []);
      setCanManage(Boolean(json.canManage));
      if (doSync) {
        setFeedback({ type: "success", text: "Student directory synced with Approved Admissions." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error while loading Hostel data." });
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadHostel(false);
    });
    return () => {
      active = false;
    };
  }, [loadHostel]);

  const stats = useMemo(() => {
    const totalHostels = hostels.length;
    const totalRooms = rooms.length;
    const totalCapacity = rooms.reduce((a, r) => a + r.capacity, 0);
    const occupiedBeds = rooms.reduce((a, r) => a + r.occupiedBeds, 0);
    const vacantBeds = Math.max(0, totalCapacity - occupiedBeds);
    const openComplaints = complaints.filter(
      (c) => c.status === "OPEN" || c.status === "IN_PROGRESS"
    ).length;
    const pendingDues = fees
      .filter((f) => f.status === "UNPAID")
      .reduce((a, f) => a + f.totalAmount, 0);
    return {
      totalHostels,
      totalRooms,
      totalCapacity,
      occupiedBeds,
      vacantBeds,
      openComplaints,
      pendingDues,
    };
  }, [hostels, rooms, complaints, fees]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return rooms.filter((r) => {
      if (selectedHostelId !== "ALL" && r.hostelId !== selectedHostelId) return false;
      if (!q) return true;
      return (
        r.roomNumber.toLowerCase().includes(q) ||
        r.floor.toLowerCase().includes(q) ||
        r.allotments.some(
          (a) =>
            (a.student?.user?.name || "").toLowerCase().includes(q) ||
            a.student.rollNumber.toLowerCase().includes(q)
        )
      );
    });
  }, [rooms, selectedHostelId, searchQuery]);

  const filteredAllotments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allotments.filter((a) => {
      if (selectedHostelId !== "ALL" && a.hostelId !== selectedHostelId) return false;
      if (allotmentStatusFilter !== "ALL" && a.status !== allotmentStatusFilter) return false;
      if (!q) return true;
      return (
        a.allotmentNo.toLowerCase().includes(q) ||
        (a.student?.user?.name || "").toLowerCase().includes(q) ||
        a.student.rollNumber.toLowerCase().includes(q) ||
        a.room.roomNumber.toLowerCase().includes(q)
      );
    });
  }, [allotments, selectedHostelId, allotmentStatusFilter, searchQuery]);

  const feeMonths = useMemo(
    () => Array.from(new Set(fees.map((f) => f.month))).sort().reverse(),
    [fees]
  );

  const filteredFees = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return fees.filter((f) => {
      if (feeMonthFilter !== "ALL" && f.month !== feeMonthFilter) return false;
      if (!q) return true;
      return (
        (f.student?.user?.name || "").toLowerCase().includes(q) ||
        f.student.rollNumber.toLowerCase().includes(q) ||
        f.allotment.room.roomNumber.toLowerCase().includes(q)
      );
    });
  }, [fees, feeMonthFilter, searchQuery]);

  const activeAllottedStudentIds = useMemo(
    () => new Set(allotments.filter((a) => a.status === "ACTIVE").map((a) => a.studentId)),
    [allotments]
  );

  const openAddHostel = () => {
    setHostelForm({
      id: "",
      name: "",
      code: "",
      genderType: "MALE",
      wardenFacultyId: "",
      wardenName: "",
      wardenPhone: "",
      totalFloors: "2",
      defaultMonthlyRent: "3000",
      defaultMessFee: "6500",
      securityDeposit: "5000",
      address: "",
    });
    setHostelModalOpen(true);
  };

  const openEditHostel = (h: HostelItem) => {
    setHostelForm({
      id: h.id,
      name: h.name,
      code: h.code,
      genderType: h.genderType,
      wardenFacultyId: h.wardenFacultyId || "",
      wardenName: h.wardenName || "",
      wardenPhone: h.wardenPhone || "",
      totalFloors: String(h.totalFloors),
      defaultMonthlyRent: String(h.defaultMonthlyRent),
      defaultMessFee: String(h.defaultMessFee),
      securityDeposit: String(h.securityDeposit),
      address: h.address || "",
    });
    setHostelModalOpen(true);
  };

  const handleSaveHostel = async (e: React.FormEvent) => {
    e.preventDefault();
    const isEdit = Boolean(hostelForm.id);
    const res = await fetch("/api/hostel", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entity: "HOSTEL", ...hostelForm }),
    });
    const json = (await res.json()) as { error?: string; name?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to save Hostel building." });
    } else {
      setFeedback({
        type: "success",
        text: isEdit ? "Hostel building updated." : `Hostel "${json.name}" created.`,
      });
      setHostelModalOpen(false);
      await loadHostel();
    }
  };

  const handleDeleteHostel = async (h: HostelItem) => {
    if (!confirm(`Delete Hostel "${h.name}"?`)) return;
    const res = await fetch(`/api/hostel?entity=HOSTEL&id=${encodeURIComponent(h.id)}`, {
      method: "DELETE",
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Cannot delete hostel." });
    } else {
      setFeedback({ type: "success", text: `Hostel "${h.name}" removed.` });
      if (selectedHostelId === h.id) setSelectedHostelId("ALL");
      await loadHostel();
    }
  };

  const openAddRoom = (batch = false, presetHostelId?: string) => {
    const firstH = presetHostelId || (selectedHostelId !== "ALL" ? selectedHostelId : hostels[0]?.id || "");
    setRoomBatchMode(batch);
    setRoomForm({
      id: "",
      hostelId: firstH,
      roomNumber: "",
      floor: "Ground Floor",
      roomType: "TRIPLE",
      capacity: "3",
      monthlyRent: "",
      facilities: "Bed, Study Table, Fan, Wardrobe",
      status: "AVAILABLE",
      prefix: "",
      startNo: "101",
      count: "5",
    });
    setRoomModalOpen(true);
  };

  const openEditRoom = (r: HostelRoomItem) => {
    setRoomBatchMode(false);
    setRoomForm({
      id: r.id,
      hostelId: r.hostelId,
      roomNumber: r.roomNumber,
      floor: r.floor,
      roomType: r.roomType,
      capacity: String(r.capacity),
      monthlyRent: r.monthlyRent !== null ? String(r.monthlyRent) : "",
      facilities: r.facilities || "",
      status: r.status,
      prefix: "",
      startNo: "101",
      count: "5",
    });
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const isEdit = Boolean(roomForm.id);
    const res = await fetch("/api/hostel", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entity: "ROOM",
        ...(roomBatchMode ? { action: "BULK_CREATE_ROOMS" } : {}),
        ...roomForm,
      }),
    });
    const json = (await res.json()) as { createdCount?: number; error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to save room." });
    } else {
      setFeedback({
        type: "success",
        text: roomBatchMode
          ? `Created ${json.createdCount || 0} room(s) cleanly.`
          : isEdit
            ? "Room updated."
            : "Room added.",
      });
      setRoomModalOpen(false);
      await loadHostel();
    }
  };

  const openAllotModal = (presetRoom?: HostelRoomItem) => {
    const h = presetRoom
      ? hostels.find((x) => x.id === presetRoom.hostelId)
      : hostels.find((x) => x.id === selectedHostelId) || hostels[0];
    const targetRoom =
      presetRoom ||
      rooms.find((r) => (!h || r.hostelId === h.id) && r.vacantBeds > 0 && r.status !== "MAINTENANCE");
    const firstUnallottedStudent = students.find((s) => !activeAllottedStudentIds.has(s.id));

    setAllotForm({
      studentId: firstUnallottedStudent?.id || "",
      hostelId: h?.id || targetRoom?.hostelId || "",
      roomId: targetRoom?.id || "",
      bedNumber: targetRoom ? `Bed ${targetRoom.occupiedBeds + 1}` : "Bed 1",
      monthlyRent: String(targetRoom?.monthlyRent ?? h?.defaultMonthlyRent ?? 3000),
      messSubscribed: true,
      monthlyMessFee: String(h?.defaultMessFee ?? 6500),
      securityDeposit: String(h?.securityDeposit ?? 5000),
      depositPaid: true,
      emergencyContactName: firstUnallottedStudent?.fatherName || "",
      emergencyContactPhone: firstUnallottedStudent?.contactNumber || "",
      homeDistrict: "",
    });
    setAllotModalOpen(true);
  };

  const handleSaveAllotment = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/hostel/allotments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...allotForm,
        monthlyRent: Number(allotForm.monthlyRent) || 0,
        monthlyMessFee: Number(allotForm.monthlyMessFee) || 0,
        securityDeposit: Number(allotForm.securityDeposit) || 0,
      }),
    });
    const json = (await res.json()) as { allotmentNo?: string; error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to allot room." });
    } else {
      setFeedback({
        type: "success",
        text: `Room allotted cleanly (${json.allotmentNo}).`,
      });
      setAllotModalOpen(false);
      await loadHostel();
    }
  };

  const handleVacate = async (a: HostelAllotmentItem) => {
    if (
      !confirm(
        `Vacate ${a.student.user?.name || "Student"} from ${a.hostel.name} Room ${a.room.roomNumber}?`
      )
    ) {
      return;
    }
    const res = await fetch("/api/hostel/allotments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: a.id, action: "VACATE" }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to vacate." });
    } else {
      setFeedback({ type: "success", text: "Student checked out and room bed freed." });
      await loadHostel();
    }
  };

  const handleTransferRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferRoomId) return;
    const res = await fetch("/api/hostel/allotments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: transferTarget.id,
        action: "TRANSFER",
        newRoomId: transferRoomId,
        bedNumber: transferBed,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Transfer failed." });
    } else {
      setFeedback({ type: "success", text: "Boarder shifted to new room cleanly." });
      setTransferTarget(null);
      await loadHostel();
    }
  };

  const handleGenerateBills = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/hostel/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        domain: "FEE_GENERATE",
        month: billMonth,
        dueDate: billDueDate,
        hostelId: billHostelId,
        utilityCharges: Number(billUtilities) || 0,
        alsoCreateChallan: billCreateChallan,
      }),
    });
    const json = (await res.json()) as {
      createdCount?: number;
      skippedCount?: number;
      error?: string;
    };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to generate bills." });
    } else {
      setFeedback({
        type: "success",
        text: `Generated ${json.createdCount || 0} Hostel/Mess bill(s) (${json.skippedCount || 0} already existed).`,
      });
      setBillModalOpen(false);
      setActiveTab("FEES");
      await loadHostel();
    }
  };

  const handleFeeAction = async (
    id: string,
    domain: "FEE_PAY" | "FEE_WAIVE" | "FEE_PUSH_CHALLAN"
  ) => {
    const res = await fetch("/api/hostel/operations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain, id }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Action failed." });
    } else {
      setFeedback({ type: "success", text: "Hostel Fee Ledger updated." });
      await loadHostel();
    }
  };

  const handleSaveVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/hostel/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "VISITOR_IN", ...visitorForm }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to log visitor." });
    } else {
      setFeedback({ type: "success", text: "Visitor check-in logged." });
      setVisitorModalOpen(false);
      await loadHostel();
    }
  };

  const handleVisitorCheckout = async (id: string) => {
    const res = await fetch("/api/hostel/operations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "VISITOR_OUT", id }),
    });
    if (res.ok) {
      setFeedback({ type: "success", text: "Visitor checked out." });
      await loadHostel();
    }
  };

  const handleSaveComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/hostel/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "COMPLAINT", ...complaintForm }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to save ticket." });
    } else {
      setFeedback({ type: "success", text: "Maintenance/Mess complaint recorded." });
      setComplaintModalOpen(false);
      await loadHostel();
    }
  };

  const handleComplaintStatus = async (id: string, status: string) => {
    const res = await fetch("/api/hostel/operations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "COMPLAINT_STATUS", id, status }),
    });
    if (res.ok) {
      setFeedback({ type: "success", text: `Ticket marked ${status}.` });
      await loadHostel();
    }
  };

  const exportHostelCSV = () => {
    const headers = [
      "Allotment No",
      "Roll No",
      "Student Name",
      "Hostel",
      "Room No",
      "Bed",
      "Rent (PKR)",
      "Mess (PKR)",
      "Status",
      "Unpaid Dues",
    ];
    const csvRows = filteredAllotments.map((a) => [
      a.allotmentNo,
      a.student.rollNumber,
      a.student.user?.name || "",
      a.hostel.name,
      a.room.roomNumber,
      a.bedNumber || "",
      a.monthlyRent,
      a.messSubscribed ? a.monthlyMessFee : 0,
      a.status,
      a.unpaidAmount,
    ]);
    const csv = [
      headers.join(","),
      ...csvRows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Hostel_Boarders_Register.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 print:space-y-0">
      <style jsx global>{`
        @media print {
          @page {
            size: letter portrait;
            margin: 8mm 9mm;
          }
          html,
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      <PortalPageHeader
        title="Hostel Management System"
        subtitle="Hostel Buildings, Floor & Room Capacity Grid, Boarder Bed Allotment, Monthly Rent & Mess Challans, Visitors & Maintenance."
        icon={<BedDouble className="w-6 h-6" />}
        badge={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-50 text-indigo-800 border border-indigo-200">
            Occupancy: {stats.occupiedBeds} / {stats.totalCapacity} Beds
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => openAllotModal()}
                disabled={hostels.length === 0 || rooms.length === 0}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-40 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Allot Room</span>
              </button>
              <button
                type="button"
                onClick={openAddHostel}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Add Hostel</span>
              </button>
              <button
                type="button"
                onClick={() => setBillModalOpen(true)}
                disabled={allotments.filter((a) => a.status === "ACTIVE").length === 0}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Generate Bills</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => loadHostel(true)}
            disabled={syncing}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span>Sync Students</span>
          </button>
        </div>
      </PortalPageHeader>

      {feedback.text && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between print:hidden ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback({ type: "", text: "" })}
            className="underline text-[11px] cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* KPI Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
        {[
          { label: "Hostel Wings", val: stats.totalHostels, cls: "bg-white border-slate-200 text-slate-900" },
          { label: "Total Rooms", val: stats.totalRooms, cls: "bg-blue-50 border-blue-200 text-blue-900" },
          { label: "Occupied Beds", val: stats.occupiedBeds, cls: "bg-indigo-50 border-indigo-200 text-indigo-900" },
          { label: "Vacant Beds", val: stats.vacantBeds, cls: "bg-emerald-50 border-emerald-200 text-emerald-900" },
          { label: "Open Tickets", val: stats.openComplaints, cls: "bg-amber-50 border-amber-200 text-amber-900" },
          { label: "Unpaid Dues", val: `Rs ${stats.pendingDues.toLocaleString()}`, cls: "bg-slate-900 border-slate-900 text-white" },
        ].map((kpi) => (
          <div key={kpi.label} className={`p-3.5 rounded-2xl border shadow-2xs ${kpi.cls}`}>
            <div className="text-[10px] font-black uppercase tracking-wider opacity-75">
              {kpi.label}
            </div>
            <div className="text-xl font-black mt-0.5">{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* Tabs & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1">
          {[
            { id: "ROOMS" as const, label: "Hostels & Rooms Grid", icon: BedDouble },
            { id: "ALLOTMENTS" as const, label: "Boarders & Allotments", icon: Users },
            { id: "FEES" as const, label: "Rent & Mess Billing", icon: Receipt },
            { id: "OPERATIONS" as const, label: "Visitors & Maintenance", icon: ClipboardList },
            { id: "PRINT" as const, label: "Official Registers & Print", icon: FileText },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer ${
                  activeTab === t.id ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:bg-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedHostelId}
            onChange={(e) => setSelectedHostelId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
          >
            <option value="ALL">-- All Hostels --</option>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>
                [{h.code}] {h.name} ({h.vacantBeds} free)
              </option>
            ))}
          </select>
          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Room / Roll No / Name..."
              className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
            />
          </div>
        </div>
      </div>

      {/* TAB 1: HOSTELS & ROOM MATRIX */}
      {activeTab === "ROOMS" && (
        <div className="space-y-4 print:hidden">
          {/* Hostel Wing Summary Cards */}
          {hostels.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-600">
                No Hostel Buildings configured yet.
              </p>
              {canManage && (
                <button
                  type="button"
                  onClick={openAddHostel}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black cursor-pointer"
                >
                  + Create First Hostel (Boys / Girls)
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {hostels.map((h) => (
                <div
                  key={h.id}
                  className={`bg-white p-4 rounded-2xl border transition-all ${
                    selectedHostelId === h.id ? "border-indigo-600 ring-2 ring-indigo-500/20" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-50 text-indigo-800 border border-indigo-200">
                        {h.code} • {h.genderType}
                      </span>
                      <h3 className="text-sm font-black text-slate-900 mt-1">{h.name}</h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Warden: {h.wardenFaculty?.user?.name || h.wardenName || "Not Assigned"}
                        {h.wardenPhone ? ` • ${h.wardenPhone}` : ""}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => openEditHostel(h)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteHostel(h)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-3 text-center text-xs bg-slate-50 p-2 rounded-xl border border-slate-100">
                    <div>
                      <div className="text-[10px] text-slate-400 font-bold">Rooms</div>
                      <div className="font-black text-slate-900">{h.roomCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-bold">Beds</div>
                      <div className="font-black text-emerald-700">
                        {h.occupiedBeds}/{h.totalCapacity}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-bold">Rent + Mess</div>
                      <div className="font-black text-slate-800">
                        Rs {(h.defaultMonthlyRent + h.defaultMessFee).toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Room Toolbar + Visual Matrix */}
          {hostels.length > 0 && (
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="text-xs font-black uppercase tracking-wider text-slate-700">
                  Room Occupancy Grid ({filteredRooms.length} Rooms)
                </div>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openAddRoom(true)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Batch Add Rooms</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddRoom(false)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Single Room</span>
                    </button>
                  </div>
                )}
              </div>

              {loading ? (
                <div className="py-10 text-center text-xs font-bold text-slate-400">Loading rooms...</div>
              ) : filteredRooms.length === 0 ? (
                <div className="py-10 text-center text-xs font-semibold text-slate-400">
                  No rooms added for selected Hostel yet. Click &ldquo;Add Single Room&rdquo; or &ldquo;Batch Add Rooms&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {filteredRooms.map((r) => {
                    const toneCls =
                      r.status === "MAINTENANCE"
                        ? "border-rose-300 bg-rose-50/40"
                        : r.vacantBeds === 0
                          ? "border-indigo-300 bg-indigo-50/40"
                          : r.occupiedBeds > 0
                            ? "border-amber-300 bg-amber-50/30"
                            : "border-emerald-300 bg-emerald-50/30";
                    return (
                      <div key={r.id} className={`p-3.5 rounded-2xl border space-y-2.5 ${toneCls}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-black uppercase text-slate-500">
                              {r.hostel.code} • {r.floor} • {r.roomType}
                            </div>
                            <div className="text-base font-black text-slate-900">
                              Room {r.roomNumber}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              r.status === "MAINTENANCE"
                                ? "bg-rose-100 text-rose-800"
                                : r.vacantBeds === 0
                                  ? "bg-indigo-100 text-indigo-800"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {r.occupiedBeds}/{r.capacity} Beds
                          </span>
                        </div>

                        <div className="space-y-1 min-h-[42px]">
                          {r.allotments.length === 0 ? (
                            <div className="text-[11px] italic text-slate-400">Empty — All beds vacant</div>
                          ) : (
                            r.allotments.map((occ) => (
                              <div
                                key={occ.id}
                                className="text-[11px] font-semibold text-slate-800 bg-white/90 px-2 py-1 rounded-lg border border-slate-200/80 flex items-center justify-between gap-1"
                              >
                                <span className="truncate">{occ.student.user?.name}</span>
                                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                  {occ.bedNumber || occ.student.rollNumber}
                                </span>
                              </div>
                            ))
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-200/60">
                            <button
                              type="button"
                              disabled={r.vacantBeds === 0 || r.status === "MAINTENANCE"}
                              onClick={() => openAllotModal(r)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black disabled:opacity-40 cursor-pointer"
                            >
                              + Allot Bed
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditRoom(r)}
                              className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BOARDERS & ALLOTMENTS */}
      {activeTab === "ALLOTMENTS" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {["ACTIVE", "VACATED", "ALL"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAllotmentStatusFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-black border cursor-pointer ${
                    allotmentStatusFilter === st
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={exportHostelCSV}
                className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => openAllotModal()}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Allotment</span>
                </button>
              )}
            </div>
          </div>

          {filteredAllotments.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No student allotments matching filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">Allotment &amp; Student</th>
                    <th className="p-3">Hostel / Room / Bed</th>
                    <th className="p-3">Monthly Fee &amp; Security</th>
                    <th className="p-3">Emergency Contact</th>
                    <th className="p-3 text-center">Status / Dues</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAllotments.map((a) => (
                    <tr key={a.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                      <td className="p-3">
                        <div className="font-mono text-[10px] font-black text-indigo-700">
                          {a.allotmentNo} • {a.student.rollNumber}
                        </div>
                        <div className="font-bold text-slate-900">{a.student.user?.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {a.student.program?.name || ""}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-800">{a.hostel.name}</div>
                        <div className="text-[11px] font-mono text-slate-600">
                          Room {a.room.roomNumber} ({a.room.floor}) • {a.bedNumber || "Bed 1"}
                        </div>
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>
                          Rent: Rs {a.monthlyRent} {a.messSubscribed ? `+ Mess: Rs ${a.monthlyMessFee}` : "(No Mess)"}
                        </div>
                        <div className="text-slate-500">
                          Security: Rs {a.securityDeposit} ({a.depositPaid ? "Paid ✓" : "Due"})
                        </div>
                      </td>
                      <td className="p-3 text-[11px]">
                        <div>{a.emergencyContactName || a.student.fatherName || "—"}</div>
                        <div className="font-mono text-slate-500">
                          {a.emergencyContactPhone || a.student.contactNumber || ""}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            a.status === "ACTIVE"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {a.status}
                        </span>
                        {a.unpaidAmount > 0 && (
                          <div className="text-[10px] font-black text-rose-600 mt-0.5">
                            Dues: Rs {a.unpaidAmount}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPrintAllotment(a);
                              setPrintMode("SLIP");
                              setActiveTab("PRINT");
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Slip / Clear
                          </button>
                          {canManage && a.status === "ACTIVE" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setTransferTarget(a);
                                  setTransferRoomId("");
                                  setTransferBed(a.bedNumber || "");
                                }}
                                className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Shift
                              </button>
                              <button
                                type="button"
                                onClick={() => handleVacate(a)}
                                className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <LogOut className="w-3 h-3" />
                                Vacate
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HOSTEL & MESS BILLING */}
      {activeTab === "FEES" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                value={feeMonthFilter}
                onChange={(e) => setFeeMonthFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
              >
                <option value="ALL">-- All Billing Months --</option>
                {feeMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => setBillModalOpen(true)}
                className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Generate Monthly Hostel &amp; Mess Bills</span>
              </button>
            )}
          </div>

          {filteredFees.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No monthly Hostel / Mess bills generated yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">Month &amp; Student</th>
                    <th className="p-3">Hostel &amp; Room</th>
                    <th className="p-3 text-right">Rent / Mess / Util</th>
                    <th className="p-3 text-right">Total (PKR)</th>
                    <th className="p-3 text-center">Status</th>
                    {canManage && <th className="p-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredFees.map((f) => (
                    <tr key={f.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                      <td className="p-3">
                        <div className="font-mono text-[10px] font-black text-indigo-700">
                          {f.month} • {f.student.rollNumber}
                        </div>
                        <div className="font-bold text-slate-900">{f.student.user?.name}</div>
                      </td>
                      <td className="p-3 text-[11px]">
                        <div>{f.allotment.hostel.name}</div>
                        <div className="font-mono text-slate-500">
                          Room {f.allotment.room.roomNumber} ({f.allotment.allotmentNo})
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono text-[11px] text-slate-600">
                        {f.roomRent} / {f.messCharges} / {f.utilityCharges}
                      </td>
                      <td className="p-3 text-right font-mono font-black text-slate-900">
                        Rs {f.totalAmount.toLocaleString()}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            f.status === "PAID"
                              ? "bg-emerald-100 text-emerald-800"
                              : f.status === "WAIVED"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {f.status}
                        </span>
                        {f.feeId && (
                          <div className="text-[10px] text-indigo-700 font-bold">Challan Linked ✓</div>
                        )}
                      </td>
                      {canManage && (
                        <td className="p-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1">
                            {f.status === "UNPAID" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleFeeAction(f.id, "FEE_PAY")}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black cursor-pointer"
                                >
                                  Mark Paid
                                </button>
                                {!f.feeId && (
                                  <button
                                    type="button"
                                    onClick={() => handleFeeAction(f.id, "FEE_PUSH_CHALLAN")}
                                    className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    + Challan
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleFeeAction(f.id, "FEE_WAIVE")}
                                  className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-bold cursor-pointer"
                                >
                                  Waive
                                </button>
                              </>
                            )}
                            {f.receiptNo && (
                              <span className="font-mono text-[10px] text-slate-500">
                                {f.receiptNo}
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VISITORS & MAINTENANCE COMPLAINTS */}
      {activeTab === "OPERATIONS" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print:hidden">
          {/* Visitor Gate Register */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="text-xs font-black uppercase text-slate-800">
                Hostel Gate Visitor Register ({visitors.length})
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setVisitorForm({
                      allotmentId: allotments.find((a) => a.status === "ACTIVE")?.id || "",
                      visitorName: "",
                      relation: "",
                      visitorCnic: "",
                      visitorPhone: "",
                      purpose: "",
                    });
                    setVisitorModalOpen(true);
                  }}
                  disabled={allotments.filter((a) => a.status === "ACTIVE").length === 0}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-black disabled:opacity-40 cursor-pointer"
                >
                  + Log Visitor
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {visitors.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-semibold">
                  No visitor entries recorded.
                </div>
              ) : (
                visitors.map((v) => (
                  <div key={v.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-900">
                        {v.visitorName}{" "}
                        {v.relation && (
                          <span className="text-[11px] font-semibold text-slate-500">
                            ({v.relation})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Visiting: <strong>{v.allotment.student.user?.name}</strong> (Room{" "}
                        {v.allotment.room.roomNumber})
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {fmtDate(v.visitDate)} • In: {v.checkInTime}
                        {v.checkOutTime ? ` • Out: ${v.checkOutTime}` : ""}
                      </div>
                    </div>
                    {canManage && !v.checkOutTime ? (
                      <button
                        type="button"
                        onClick={() => handleVisitorCheckout(v.id)}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-black cursor-pointer shrink-0"
                      >
                        Check Out
                      </button>
                    ) : (
                      <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                        {v.checkOutTime ? "Exited ✓" : "Inside"}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Maintenance & Mess Complaints */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="text-xs font-black uppercase text-slate-800 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-amber-600" />
                <span>Maintenance &amp; Mess Tickets ({complaints.length})</span>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setComplaintForm({
                      hostelId: hostels[0]?.id || "",
                      roomId: "",
                      studentId: "",
                      category: "MAINTENANCE",
                      title: "",
                      description: "",
                      priority: "MEDIUM",
                    });
                    setComplaintModalOpen(true);
                  }}
                  disabled={hostels.length === 0}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-black disabled:opacity-40 cursor-pointer"
                >
                  + Log Issue
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {complaints.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-semibold">
                  No maintenance or mess issues reported.
                </div>
              ) : (
                complaints.map((c) => (
                  <div key={c.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-black">
                          {c.category}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black ${
                            c.priority === "URGENT" || c.priority === "HIGH"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-blue-50 text-blue-700"
                          }`}
                        >
                          {c.priority}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 mt-1">{c.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.hostel.name}
                        {c.room ? ` • Room ${c.room.roomNumber}` : ""}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          c.status === "RESOLVED" || c.status === "CLOSED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {c.status}
                      </span>
                      {canManage && c.status !== "RESOLVED" && (
                        <button
                          type="button"
                          onClick={() => handleComplaintStatus(c.id, "RESOLVED")}
                          className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer flex items-center gap-0.5"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5 & PRINT AREA */}
      <div className={activeTab === "PRINT" ? "space-y-4" : "hidden print:block"}>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "OCCUPANCY" as const, label: "Hostel Occupancy Register" },
              { id: "FEES" as const, label: "Monthly Rent & Mess Dues Sheet" },
              { id: "SLIP" as const, label: "Allotment / Clearance Certificate" },
            ].map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => setPrintMode(pm.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border cursor-pointer ${
                  printMode === pm.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200"
                }`}
              >
                {pm.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Hostel Sheet</span>
          </button>
        </div>

        {printMode === "SLIP" && (printAllotment || allotments[0]) ? (
          <div className="bg-white border-2 border-black p-8 max-w-3xl mx-auto rounded-2xl print:rounded-none space-y-5 font-serif">
            {(() => {
              const target = printAllotment || allotments[0];
              return (
                <>
                  <div className="flex items-center justify-between border-b-2 border-black pb-3">
                    <div>
                      <div className="text-lg font-black uppercase">{collegeName}</div>
                      {collegeTagline && <div className="text-xs uppercase">{collegeTagline}</div>}
                      <div className="text-sm font-black underline mt-1">
                        HOSTEL ALLOTMENT &amp; NO-DUES CLEARANCE SLIP
                      </div>
                    </div>
                    {collegeLogo && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={collegeLogo} alt="Logo" className="w-14 h-14 object-contain" />
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs font-sans">
                    <div>
                      <strong>Allotment No:</strong> {target.allotmentNo}
                    </div>
                    <div>
                      <strong>Status:</strong> {target.status}
                    </div>
                    <div>
                      <strong>Student Name:</strong> {target.student.user?.name}
                    </div>
                    <div>
                      <strong>Roll Number:</strong> {target.student.rollNumber}
                    </div>
                    <div>
                      <strong>Hostel Wing:</strong> {target.hostel.name}
                    </div>
                    <div>
                      <strong>Room / Bed:</strong> Room {target.room.roomNumber} ({target.bedNumber})
                    </div>
                    <div>
                      <strong>Monthly Rent + Mess:</strong> Rs {target.monthlyRent} + Rs{" "}
                      {target.messSubscribed ? target.monthlyMessFee : 0}
                    </div>
                    <div>
                      <strong>Pending Hostel Dues:</strong> Rs {target.unpaidAmount}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-10 pt-12 text-center text-xs font-sans font-bold">
                    <div>
                      <div className="border-b border-black w-48 mx-auto h-6" />
                      <div>Hostel Warden Signature</div>
                    </div>
                    <div>
                      <div className="border-b border-black w-48 mx-auto h-6" />
                      <div>Principal / Bursar Seal</div>
                    </div>
                  </div>
                  <IALPrintFooter />
                </>
              );
            })()}
          </div>
        ) : (
          <div className="bg-white p-6 rounded-2xl border border-slate-300 print:border-none print:p-0 space-y-4 font-serif">
            <div className="text-center border-b-2 border-black pb-2">
              <div className="text-lg font-black uppercase">{collegeName}</div>
              <div className="text-sm font-black uppercase">
                {printMode === "FEES"
                  ? "HOSTEL MONTHLY RENT & MESS BILLING REGISTER"
                  : "OFFICIAL HOSTEL BOARDERS & ROOM OCCUPANCY REGISTER"}
              </div>
              <div className="text-xs font-sans">
                Printed: {new Date().toLocaleDateString("en-GB")}
              </div>
            </div>

            {printMode === "FEES" ? (
              <table className="w-full border-collapse border border-black text-xs font-sans">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-black p-2">#</th>
                    <th className="border border-black p-2">Month</th>
                    <th className="border border-black p-2 text-left">Roll No &amp; Student</th>
                    <th className="border border-black p-2">Hostel / Room</th>
                    <th className="border border-black p-2 text-right">Rent + Mess</th>
                    <th className="border border-black p-2 text-right">Total</th>
                    <th className="border border-black p-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFees.map((f, idx) => (
                    <tr key={f.id}>
                      <td className="border border-black p-2 text-center">{idx + 1}</td>
                      <td className="border border-black p-2 text-center font-mono">{f.month}</td>
                      <td className="border border-black p-2">
                        {f.student.rollNumber} — {f.student.user?.name}
                      </td>
                      <td className="border border-black p-2 text-center">
                        {f.allotment.hostel.code} / {f.allotment.room.roomNumber}
                      </td>
                      <td className="border border-black p-2 text-right">
                        Rs {f.roomRent} + {f.messCharges}
                      </td>
                      <td className="border border-black p-2 text-right font-bold">
                        Rs {f.totalAmount}
                      </td>
                      <td className="border border-black p-2 text-center font-bold">{f.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse border border-black text-xs font-sans">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-black p-2">#</th>
                    <th className="border border-black p-2">Allotment No</th>
                    <th className="border border-black p-2 text-left">Student &amp; Roll No</th>
                    <th className="border border-black p-2 text-left">Hostel &amp; Room</th>
                    <th className="border border-black p-2">Emergency Contact</th>
                    <th className="border border-black p-2 text-right">Unpaid Dues</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAllotments.map((a, idx) => (
                    <tr key={a.id}>
                      <td className="border border-black p-2 text-center">{idx + 1}</td>
                      <td className="border border-black p-2 font-mono">{a.allotmentNo}</td>
                      <td className="border border-black p-2">
                        <strong>{a.student.user?.name}</strong> ({a.student.rollNumber})
                      </td>
                      <td className="border border-black p-2">
                        {a.hostel.name} — Room {a.room.roomNumber} ({a.bedNumber})
                      </td>
                      <td className="border border-black p-2 text-center">
                        {a.emergencyContactPhone || a.student.contactNumber || "—"}
                      </td>
                      <td className="border border-black p-2 text-right font-bold">
                        Rs {a.unpaidAmount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <IALPrintFooter />
          </div>
        )}
      </div>

      {/* ADD / EDIT HOSTEL MODAL */}
      {hostelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">
                {hostelForm.id ? "Edit Hostel Wing" : "Create Hostel Building"}
              </h3>
              <button type="button" onClick={() => setHostelModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveHostel} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Hostel Name *</label>
                  <input
                    required
                    value={hostelForm.name}
                    onChange={(e) => setHostelForm({ ...hostelForm, name: e.target.value })}
                    placeholder="e.g. Bolan Boys Hostel"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Hostel Code *</label>
                  <input
                    required
                    value={hostelForm.code}
                    onChange={(e) => setHostelForm({ ...hostelForm, code: e.target.value })}
                    placeholder="e.g. BBH-1"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Category / Wing</label>
                  <select
                    value={hostelForm.genderType}
                    onChange={(e) => setHostelForm({ ...hostelForm, genderType: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="MALE">Boys Hostel</option>
                    <option value="FEMALE">Girls Hostel</option>
                    <option value="STAFF">Faculty / Staff Hostel</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Assign Faculty Warden (Optional)
                  </label>
                  <select
                    value={hostelForm.wardenFacultyId}
                    onChange={(e) => {
                      const f = facultyList.find((x) => x.id === e.target.value);
                      setHostelForm({
                        ...hostelForm,
                        wardenFacultyId: e.target.value,
                        wardenName: f?.name || hostelForm.wardenName,
                        wardenPhone: f?.contactNumber || hostelForm.wardenPhone,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">-- Manual Warden Entry --</option>
                    {facultyList.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.designation || "Faculty"})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Warden Name</label>
                  <input
                    value={hostelForm.wardenName}
                    onChange={(e) => setHostelForm({ ...hostelForm, wardenName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Warden Phone</label>
                  <input
                    value={hostelForm.wardenPhone}
                    onChange={(e) => setHostelForm({ ...hostelForm, wardenPhone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Default Monthly Rent (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={hostelForm.defaultMonthlyRent}
                    onChange={(e) =>
                      setHostelForm({ ...hostelForm, defaultMonthlyRent: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Default Monthly Mess (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={hostelForm.defaultMessFee}
                    onChange={(e) => setHostelForm({ ...hostelForm, defaultMessFee: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Security Deposit (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={hostelForm.securityDeposit}
                    onChange={(e) =>
                      setHostelForm({ ...hostelForm, securityDeposit: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Total Floors</label>
                  <input
                    type="number"
                    min={1}
                    value={hostelForm.totalFloors}
                    onChange={(e) => setHostelForm({ ...hostelForm, totalFloors: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setHostelModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white font-black cursor-pointer"
                >
                  Save Hostel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / BATCH / EDIT ROOM MODAL */}
      {roomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">
                {roomBatchMode
                  ? "Batch Create Hostel Rooms"
                  : roomForm.id
                    ? "Edit Hostel Room"
                    : "Add Hostel Room"}
              </h3>
              <button type="button" onClick={() => setRoomModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRoom} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Hostel Building *</label>
                <select
                  required
                  disabled={Boolean(roomForm.id)}
                  value={roomForm.hostelId}
                  onChange={(e) => setRoomForm({ ...roomForm, hostelId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  {hostels.map((h) => (
                    <option key={h.id} value={h.id}>
                      [{h.code}] {h.name}
                    </option>
                  ))}
                </select>
              </div>

              {roomBatchMode ? (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Prefix (Opt)</label>
                    <input
                      value={roomForm.prefix}
                      onChange={(e) => setRoomForm({ ...roomForm, prefix: e.target.value })}
                      placeholder="e.g. G-"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Start No</label>
                    <input
                      type="number"
                      required
                      value={roomForm.startNo}
                      onChange={(e) => setRoomForm({ ...roomForm, startNo: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">How Many</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={roomForm.count}
                      onChange={(e) => setRoomForm({ ...roomForm, count: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Room Number *</label>
                  <input
                    required
                    value={roomForm.roomNumber}
                    onChange={(e) => setRoomForm({ ...roomForm, roomNumber: e.target.value })}
                    placeholder="e.g. 101 or G-01"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Floor</label>
                  <input
                    value={roomForm.floor}
                    onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Type</label>
                  <select
                    value={roomForm.roomType}
                    onChange={(e) => setRoomForm({ ...roomForm, roomType: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="SINGLE">SINGLE (1)</option>
                    <option value="DOUBLE">DOUBLE (2)</option>
                    <option value="TRIPLE">TRIPLE (3)</option>
                    <option value="DORMITORY">DORMITORY</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Bed Capacity</label>
                  <input
                    type="number"
                    min={1}
                    value={roomForm.capacity}
                    onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Room Rent Override (Blank = Hostel Default)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={roomForm.monthlyRent}
                    onChange={(e) => setRoomForm({ ...roomForm, monthlyRent: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                {roomForm.id && (
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Room Status</label>
                    <select
                      value={roomForm.status}
                      onChange={(e) => setRoomForm({ ...roomForm, status: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                >
                  {roomBatchMode ? "Create Rooms" : "Save Room"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ALLOT STUDENT TO ROOM MODAL */}
      {allotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-emerald-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Allot Hostel Room &amp; Bed to Student</h3>
              <button type="button" onClick={() => setAllotModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAllotment} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Select Student *</label>
                <select
                  required
                  value={allotForm.studentId}
                  onChange={(e) => {
                    const st = students.find((s) => s.id === e.target.value);
                    setAllotForm({
                      ...allotForm,
                      studentId: e.target.value,
                      emergencyContactName: st?.fatherName || "",
                      emergencyContactPhone: st?.contactNumber || "",
                    });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="">-- Choose Student --</option>
                  {students
                    .filter((s) => !activeAllottedStudentIds.has(s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.rollNumber} — {s.name} ({s.programName})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Hostel *</label>
                  <select
                    required
                    value={allotForm.hostelId}
                    onChange={(e) => {
                      const h = hostels.find((x) => x.id === e.target.value);
                      const firstRoom = rooms.find(
                        (r) =>
                          r.hostelId === e.target.value &&
                          r.vacantBeds > 0 &&
                          r.status !== "MAINTENANCE"
                      );
                      setAllotForm({
                        ...allotForm,
                        hostelId: e.target.value,
                        roomId: firstRoom?.id || "",
                        monthlyRent: String(firstRoom?.monthlyRent ?? h?.defaultMonthlyRent ?? 3000),
                        monthlyMessFee: String(h?.defaultMessFee ?? 6500),
                        securityDeposit: String(h?.securityDeposit ?? 5000),
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    {hostels.map((h) => (
                      <option key={h.id} value={h.id}>
                        [{h.code}] {h.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Vacant Room *</label>
                  <select
                    required
                    value={allotForm.roomId}
                    onChange={(e) => {
                      const r = rooms.find((x) => x.id === e.target.value);
                      setAllotForm({
                        ...allotForm,
                        roomId: e.target.value,
                        bedNumber: r ? `Bed ${r.occupiedBeds + 1}` : "Bed 1",
                        ...(r?.monthlyRent !== null && r?.monthlyRent !== undefined
                          ? { monthlyRent: String(r.monthlyRent) }
                          : {}),
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">-- Select Room --</option>
                    {rooms
                      .filter(
                        (r) =>
                          r.hostelId === allotForm.hostelId &&
                          r.vacantBeds > 0 &&
                          r.status !== "MAINTENANCE"
                      )
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Room {r.roomNumber} ({r.floor}) — {r.vacantBeds}/{r.capacity} free
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Bed No</label>
                  <input
                    value={allotForm.bedNumber}
                    onChange={(e) => setAllotForm({ ...allotForm, bedNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Monthly Rent (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={allotForm.monthlyRent}
                    onChange={(e) => setAllotForm({ ...allotForm, monthlyRent: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Monthly Mess Fee (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={allotForm.monthlyMessFee}
                    onChange={(e) =>
                      setAllotForm({ ...allotForm, monthlyMessFee: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Security Deposit (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={allotForm.securityDeposit}
                    onChange={(e) =>
                      setAllotForm({ ...allotForm, securityDeposit: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Guardian / Emergency Contact</label>
                  <input
                    value={allotForm.emergencyContactName}
                    onChange={(e) =>
                      setAllotForm({ ...allotForm, emergencyContactName: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Emergency Phone</label>
                  <input
                    value={allotForm.emergencyContactPhone}
                    onChange={(e) =>
                      setAllotForm({ ...allotForm, emergencyContactPhone: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allotForm.messSubscribed}
                    onChange={(e) =>
                      setAllotForm({ ...allotForm, messSubscribed: e.target.checked })
                    }
                  />
                  <span>Include Hostel Mess Subscription</span>
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allotForm.depositPaid}
                    onChange={(e) => setAllotForm({ ...allotForm, depositPaid: e.target.checked })}
                  />
                  <span>Security Deposit Paid</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setAllotModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer"
                >
                  Confirm Room Allotment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TRANSFER ROOM MODAL */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-indigo-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Shift Boarder to Another Room</h3>
              <button type="button" onClick={() => setTransferTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleTransferRoom} className="p-6 space-y-3 text-xs">
              <div className="font-bold text-slate-900">
                {transferTarget.student.user?.name} — Current: {transferTarget.hostel.name} Room{" "}
                {transferTarget.room.roomNumber}
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Select New Vacant Room *</label>
                <select
                  required
                  value={transferRoomId}
                  onChange={(e) => setTransferRoomId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="">-- Choose Room --</option>
                  {rooms
                    .filter(
                      (r) =>
                        r.id !== transferTarget.roomId &&
                        r.vacantBeds > 0 &&
                        r.status !== "MAINTENANCE"
                    )
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        [{r.hostel.code}] Room {r.roomNumber} ({r.vacantBeds} free)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">New Bed Label</label>
                <input
                  value={transferBed}
                  onChange={(e) => setTransferBed(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-black cursor-pointer"
                >
                  Transfer Student
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GENERATE MONTHLY HOSTEL & MESS BILLS MODAL */}
      {billModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-amber-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Generate Monthly Hostel &amp; Mess Bills</h3>
              <button type="button" onClick={() => setBillModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleGenerateBills} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Billing Month *</label>
                  <input
                    type="month"
                    required
                    value={billMonth}
                    onChange={(e) => setBillMonth(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Due Date *</label>
                  <input
                    type="date"
                    required
                    value={billDueDate}
                    onChange={(e) => setBillDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Target Hostel</label>
                <select
                  value={billHostelId}
                  onChange={(e) => setBillHostelId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="ALL">All Active Hostels</option>
                  {hostels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Extra Utility / Gas / Electricity Charge (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={billUtilities}
                  onChange={(e) => setBillUtilities(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <label className="flex items-center gap-2 font-bold text-indigo-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={billCreateChallan}
                  onChange={(e) => setBillCreateChallan(e.target.checked)}
                />
                <span>Also push bills into College Fee Challan Ledger</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setBillModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 text-white font-black cursor-pointer"
                >
                  Generate Bills
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VISITOR ENTRY MODAL */}
      {visitorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Log Hostel Gate Visitor</h3>
              <button type="button" onClick={() => setVisitorModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveVisitor} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Hostel Boarder *</label>
                <select
                  required
                  value={visitorForm.allotmentId}
                  onChange={(e) => setVisitorForm({ ...visitorForm, allotmentId: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  {allotments
                    .filter((a) => a.status === "ACTIVE")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.student.user?.name} — {a.hostel.code} Room {a.room.roomNumber}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Visitor Name *</label>
                <input
                  required
                  value={visitorForm.visitorName}
                  onChange={(e) => setVisitorForm({ ...visitorForm, visitorName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Relation</label>
                  <input
                    value={visitorForm.relation}
                    onChange={(e) => setVisitorForm({ ...visitorForm, relation: e.target.value })}
                    placeholder="Father / Brother"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Visitor CNIC</label>
                  <input
                    value={visitorForm.visitorCnic}
                    onChange={(e) => setVisitorForm({ ...visitorForm, visitorCnic: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Purpose / Phone</label>
                <input
                  value={visitorForm.purpose}
                  onChange={(e) => setVisitorForm({ ...visitorForm, purpose: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setVisitorModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                >
                  Check In Visitor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COMPLAINT / MAINTENANCE MODAL */}
      {complaintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-amber-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Log Maintenance / Mess Issue</h3>
              <button
                type="button"
                onClick={() => setComplaintModalOpen(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveComplaint} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Hostel *</label>
                  <select
                    required
                    value={complaintForm.hostelId}
                    onChange={(e) => setComplaintForm({ ...complaintForm, hostelId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    {hostels.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Room (Opt)</label>
                  <select
                    value={complaintForm.roomId}
                    onChange={(e) => setComplaintForm({ ...complaintForm, roomId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">Common Area</option>
                    {rooms
                      .filter((r) => r.hostelId === complaintForm.hostelId)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          Room {r.roomNumber}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Category</label>
                  <select
                    value={complaintForm.category}
                    onChange={(e) => setComplaintForm({ ...complaintForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="ELECTRICAL">ELECTRICAL</option>
                    <option value="PLUMBING">PLUMBING</option>
                    <option value="FURNITURE">FURNITURE</option>
                    <option value="MESS">MESS / FOOD</option>
                    <option value="INTERNET">INTERNET / WI-FI</option>
                    <option value="DISCIPLINE">DISCIPLINE</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Priority</label>
                  <select
                    value={complaintForm.priority}
                    onChange={(e) => setComplaintForm({ ...complaintForm, priority: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="URGENT">URGENT</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Issue Summary *</label>
                <input
                  required
                  value={complaintForm.title}
                  onChange={(e) => setComplaintForm({ ...complaintForm, title: e.target.value })}
                  placeholder="e.g. Ceiling fan not working in Room 102"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Details</label>
                <textarea
                  rows={2}
                  value={complaintForm.description}
                  onChange={(e) =>
                    setComplaintForm({ ...complaintForm, description: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setComplaintModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 text-white font-black cursor-pointer"
                >
                  Submit Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
