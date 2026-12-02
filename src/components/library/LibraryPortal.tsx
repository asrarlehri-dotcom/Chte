"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Library,
  BookOpen,
  Plus,
  Search,
  RefreshCw,
  ArrowLeftRight,
  Users,
  Printer,
  Download,
  Upload,
  Sliders,
  Edit,
  Trash2,
  CreditCard,
  RotateCcw,
  FileText,
  X,
} from "lucide-react";
import { PortalPageHeader } from "@/components/common/PortalPageHeader";
import { IALPrintFooter } from "@/components/common/IALBranding";
import { useSettings } from "@/lib/useSettings";
import { parseGenericCSV } from "@/lib/domainParsers";

interface DepartmentOption {
  id: string;
  name: string;
  code: string;
}

interface LibraryBookItem {
  id: string;
  accessionNo: string;
  title: string;
  author: string;
  isbn: string | null;
  publisher: string | null;
  edition: string | null;
  publishYear: number | null;
  category: string;
  subject: string | null;
  language: string;
  rackNo: string | null;
  shelfNo: string | null;
  totalCopies: number;
  availableCopies: number;
  price: number | null;
  condition: string;
  description: string | null;
  departmentId: string | null;
  department?: DepartmentOption | null;
}

interface LibraryMemberItem {
  id: string;
  cardNumber: string;
  memberType: "STUDENT" | "FACULTY";
  studentId: string | null;
  facultyId: string | null;
  maxBooksAllowed: number;
  borrowDaysLimit: number;
  status: "ACTIVE" | "SUSPENDED" | "CLEARED";
  validUntil: string | null;
  remarks: string | null;
  displayName: string;
  identifier: string;
  affiliation: string;
  activeLoans: number;
  pendingFines: number;
}

interface LibraryIssueItem {
  id: string;
  issueNumber: string;
  bookId: string;
  memberId: string;
  studentId: string | null;
  facultyId: string | null;
  issueDate: string;
  dueDate: string;
  returnDate: string | null;
  status: string;
  effectiveStatus: string;
  overdueDays: number;
  renewCount: number;
  dailyFineRate: number;
  fineAmount: number;
  effectiveFineAmount: number;
  finePaid: boolean;
  fineWaived: boolean;
  feeId: string | null;
  remarks: string | null;
  issuedBy: string | null;
  returnedTo: string | null;
  book: {
    id: string;
    accessionNo: string;
    title: string;
    author: string;
    price: number | null;
    rackNo: string | null;
  };
  member: {
    id: string;
    cardNumber: string;
    memberType: string;
    student?: {
      rollNumber: string;
      user?: { name: string } | null;
      program?: { name: string } | null;
    } | null;
    faculty?: {
      designation: string | null;
      user?: { name: string } | null;
      department?: { name: string } | null;
    } | null;
  };
}

interface LibraryConfig {
  studentMaxBooks: number;
  studentBorrowDays: number;
  facultyMaxBooks: number;
  facultyBorrowDays: number;
  dailyFineRate: number;
  lostBookMultiplier: number;
}

const BOOK_CATEGORIES = [
  "TEXTBOOK",
  "REFERENCE",
  "RESEARCH",
  "LITERATURE",
  "MAGAZINE",
  "THESIS",
  "ISLAMIC",
  "GENERAL",
];

const BLANK_BOOK_FORM = {
  id: "",
  accessionNo: "",
  title: "",
  author: "",
  isbn: "",
  publisher: "",
  edition: "",
  publishYear: "",
  category: "TEXTBOOK",
  subject: "",
  language: "English",
  rackNo: "",
  shelfNo: "",
  totalCopies: "1",
  price: "0",
  condition: "GOOD",
  departmentId: "",
  description: "",
};

function formatDate(d?: string | null): string {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleDateString("en-GB");
  } catch {
    return "—";
  }
}

export default function LibraryPortal() {
  const { collegeName, collegeLogo, collegeTagline } = useSettings();
  const [activeTab, setActiveTab] = useState<"CATALOG" | "CIRCULATION" | "MEMBERS" | "PRINT">("CATALOG");
  const [loading, setLoading] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | ""; text: string }>({
    type: "",
    text: "",
  });

  const [books, setBooks] = useState<LibraryBookItem[]>([]);
  const [members, setMembers] = useState<LibraryMemberItem[]>([]);
  const [issues, setIssues] = useState<LibraryIssueItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [config, setConfig] = useState<LibraryConfig>({
    studentMaxBooks: 3,
    studentBorrowDays: 14,
    facultyMaxBooks: 5,
    facultyBorrowDays: 30,
    dailyFineRate: 20,
    lostBookMultiplier: 1,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [issueStatusFilter, setIssueStatusFilter] = useState("ALL");
  const [memberTypeFilter, setMemberTypeFilter] = useState("ALL");

  // Modals & Forms
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [bookForm, setBookForm] = useState(BLANK_BOOK_FORM);
  const [savingBook, setSavingBook] = useState(false);

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueBookId, setIssueBookId] = useState("");
  const [issueMemberId, setIssueMemberId] = useState("");
  const [issueDueDate, setIssueDueDate] = useState("");
  const [issueRemarks, setIssueRemarks] = useState("");
  const [issuingBook, setIssuingBook] = useState(false);

  const [returnTarget, setReturnTarget] = useState<LibraryIssueItem | null>(null);
  const [returnFineInput, setReturnFineInput] = useState("0");
  const [returnFinePaid, setReturnFinePaid] = useState(true);
  const [returnPostFee, setReturnPostFee] = useState(false);
  const [returnRemarks, setReturnRemarks] = useState("");
  const [processingReturn, setProcessingReturn] = useState(false);

  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<LibraryConfig>(config);

  const [editingMember, setEditingMember] = useState<LibraryMemberItem | null>(null);
  const [memberMaxBooks, setMemberMaxBooks] = useState("3");
  const [memberBorrowDays, setMemberBorrowDays] = useState("14");
  const [memberStatus, setMemberStatus] = useState<"ACTIVE" | "SUSPENDED" | "CLEARED">("ACTIVE");

  const [printMode, setPrintMode] = useState<"STOCK" | "OVERDUE" | "CARD" | "CLEARANCE">("STOCK");
  const [printMember, setPrintMember] = useState<LibraryMemberItem | null>(null);
  const [syncingMembers, setSyncingMembers] = useState(false);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/library");
      const json = (await res.json()) as {
        books?: LibraryBookItem[];
        members?: LibraryMemberItem[];
        issues?: LibraryIssueItem[];
        departments?: DepartmentOption[];
        config?: LibraryConfig;
        canManage?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to load Library records." });
        return;
      }
      setBooks(Array.isArray(json.books) ? json.books : []);
      setMembers(Array.isArray(json.members) ? json.members : []);
      setIssues(Array.isArray(json.issues) ? json.issues : []);
      setDepartments(Array.isArray(json.departments) ? json.departments : []);
      if (json.config) {
        setConfig(json.config);
        setPolicyDraft(json.config);
      }
      setCanManage(Boolean(json.canManage));
    } catch {
      setFeedback({ type: "error", text: "Network error loading Library data." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadLibrary();
    });
    return () => {
      active = false;
    };
  }, [loadLibrary]);

  const stats = useMemo(() => {
    const totalTitles = books.length;
    const totalCopies = books.reduce((a, b) => a + b.totalCopies, 0);
    const availableCopies = books.reduce((a, b) => a + b.availableCopies, 0);
    const activeLoans = issues.filter(
      (i) => i.effectiveStatus === "ISSUED" || i.effectiveStatus === "OVERDUE"
    ).length;
    const overdueCount = issues.filter((i) => i.effectiveStatus === "OVERDUE").length;
    const pendingFineTotal = issues
      .filter((i) => !i.finePaid && !i.fineWaived && i.effectiveFineAmount > 0)
      .reduce((a, b) => a + b.effectiveFineAmount, 0);
    return {
      totalTitles,
      totalCopies,
      availableCopies,
      activeLoans,
      overdueCount,
      pendingFineTotal,
    };
  }, [books, issues]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return books.filter((b) => {
      if (categoryFilter !== "ALL" && b.category !== categoryFilter) return false;
      if (deptFilter !== "ALL" && b.departmentId !== deptFilter) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.accessionNo.toLowerCase().includes(q) ||
        (b.isbn || "").toLowerCase().includes(q) ||
        (b.rackNo || "").toLowerCase().includes(q)
      );
    });
  }, [books, searchQuery, categoryFilter, deptFilter]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return issues.filter((iss) => {
      if (issueStatusFilter !== "ALL" && iss.effectiveStatus !== issueStatusFilter) return false;
      if (!q) return true;
      const memberName =
        iss.member?.student?.user?.name || iss.member?.faculty?.user?.name || "";
      return (
        iss.issueNumber.toLowerCase().includes(q) ||
        iss.book.title.toLowerCase().includes(q) ||
        iss.book.accessionNo.toLowerCase().includes(q) ||
        iss.member.cardNumber.toLowerCase().includes(q) ||
        memberName.toLowerCase().includes(q)
      );
    });
  }, [issues, issueStatusFilter, searchQuery]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return members.filter((m) => {
      if (memberTypeFilter !== "ALL" && m.memberType !== memberTypeFilter) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.cardNumber.toLowerCase().includes(q) ||
        m.identifier.toLowerCase().includes(q) ||
        m.affiliation.toLowerCase().includes(q)
      );
    });
  }, [members, memberTypeFilter, searchQuery]);

  const openAddBook = () => {
    setBookForm(BLANK_BOOK_FORM);
    setBookModalOpen(true);
  };

  const openEditBook = (b: LibraryBookItem) => {
    setBookForm({
      id: b.id,
      accessionNo: b.accessionNo,
      title: b.title,
      author: b.author,
      isbn: b.isbn || "",
      publisher: b.publisher || "",
      edition: b.edition || "",
      publishYear: b.publishYear ? String(b.publishYear) : "",
      category: b.category,
      subject: b.subject || "",
      language: b.language || "English",
      rackNo: b.rackNo || "",
      shelfNo: b.shelfNo || "",
      totalCopies: String(b.totalCopies),
      price: String(b.price ?? 0),
      condition: b.condition || "GOOD",
      departmentId: b.departmentId || "",
      description: b.description || "",
    });
    setBookModalOpen(true);
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBook(true);
    setFeedback({ type: "", text: "" });
    try {
      const isEdit = Boolean(bookForm.id);
      const res = await fetch("/api/library", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bookForm),
      });
      const json = (await res.json()) as { title?: string; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to save book." });
      } else {
        setFeedback({
          type: "success",
          text: isEdit ? "Book details updated." : `Book "${json.title}" added to catalog.`,
        });
        setBookModalOpen(false);
        await loadLibrary();
      }
    } finally {
      setSavingBook(false);
    }
  };

  const handleDeleteBook = async (b: LibraryBookItem) => {
    if (!confirm(`Archive "${b.title}" (${b.accessionNo}) from Library catalog?`)) return;
    const res = await fetch(`/api/library?id=${encodeURIComponent(b.id)}`, { method: "DELETE" });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to delete book." });
    } else {
      setFeedback({ type: "success", text: `Removed "${b.title}" from active catalog.` });
      await loadLibrary();
    }
  };

  const handleBulkCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseGenericCSV(text);
    e.target.value = "";
    if (parsed.length === 0) {
      setFeedback({ type: "error", text: "CSV file has no valid rows." });
      return;
    }
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "BULK_IMPORT", books: parsed }),
    });
    const json = (await res.json()) as { created?: number; skipped?: number; error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Bulk import failed." });
    } else {
      setFeedback({
        type: "success",
        text: `Imported ${json.created || 0} book(s)${json.skipped ? `, skipped ${json.skipped}` : ""}.`,
      });
      await loadLibrary();
    }
  };

  const downloadBookSampleCSV = () => {
    const sample = [
      "accessionNo,title,author,isbn,category,publisher,edition,publishYear,rackNo,shelfNo,totalCopies,price",
      "LIB-2026-0001,Calculus & Analytical Geometry,Howard Anton,9780471482734,TEXTBOOK,Wiley,10th,2022,R-01,S-A,12,2400",
      "LIB-2026-0002,Operating System Concepts,Abraham Silberschatz,9781119800361,TEXTBOOK,Wiley,10th,2021,R-02,S-B,8,2950",
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Library_Books_Sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSyncMembers = async () => {
    setSyncingMembers(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/library/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SYNC_ALL" }),
      });
      const json = (await res.json()) as {
        syncedStudents?: number;
        syncedFaculty?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to sync members." });
      } else {
        setFeedback({
          type: "success",
          text: `Library Members synced: +${json.syncedStudents || 0} Student(s), +${json.syncedFaculty || 0} Faculty Member(s).`,
        });
        await loadLibrary();
      }
    } finally {
      setSyncingMembers(false);
    }
  };

  const openIssueModal = (preselectedBookId?: string) => {
    const firstAvail = books.find((b) => b.availableCopies > 0)?.id || "";
    const firstMem = members.find((m) => m.status === "ACTIVE")?.id || "";
    setIssueBookId(preselectedBookId || firstAvail);
    setIssueMemberId(firstMem);
    setIssueDueDate("");
    setIssueRemarks("");
    setIssueModalOpen(true);
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssuingBook(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/library/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookId: issueBookId,
          memberId: issueMemberId,
          dueDate: issueDueDate || undefined,
          remarks: issueRemarks,
        }),
      });
      const json = (await res.json()) as { issueNumber?: string; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to issue book." });
      } else {
        setFeedback({
          type: "success",
          text: `Book issued cleanly (Slip ${json.issueNumber}).`,
        });
        setIssueModalOpen(false);
        setActiveTab("CIRCULATION");
        await loadLibrary();
      }
    } finally {
      setIssuingBook(false);
    }
  };

  const openReturnDialog = (iss: LibraryIssueItem) => {
    setReturnTarget(iss);
    setReturnFineInput(String(iss.effectiveFineAmount || 0));
    setReturnFinePaid(iss.effectiveFineAmount === 0);
    setReturnPostFee(Boolean(iss.studentId && iss.effectiveFineAmount > 0));
    setReturnRemarks("");
  };

  const handleProcessReturn = async () => {
    if (!returnTarget) return;
    setProcessingReturn(true);
    try {
      const res = await fetch("/api/library/issues", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: returnTarget.id,
          action: "RETURN",
          customFine: Number(returnFineInput) || 0,
          finePaid: returnFinePaid,
          postFineToFee: returnPostFee,
          remarks: returnRemarks || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to return book." });
      } else {
        setFeedback({
          type: "success",
          text: `Book "${returnTarget.book.title}" returned cleanly.`,
        });
        setReturnTarget(null);
        await loadLibrary();
      }
    } finally {
      setProcessingReturn(false);
    }
  };

  const handleCirculationQuickAction = async (
    iss: LibraryIssueItem,
    action: "RENEW" | "MARK_LOST" | "PAY_FINE" | "WAIVE_FINE" | "POST_FEE"
  ) => {
    if (
      action === "MARK_LOST" &&
      !confirm(`Mark "${iss.book.title}" as LOST and charge replacement fine?`)
    ) {
      return;
    }
    const res = await fetch("/api/library/issues", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: iss.id, action }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Action failed." });
    } else {
      setFeedback({
        type: "success",
        text: `Circulation status updated (${action.replace("_", " ")}).`,
      });
      await loadLibrary();
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SAVE_CONFIG", config: policyDraft }),
    });
    const json = (await res.json()) as { config?: LibraryConfig; error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to update policy." });
    } else {
      if (json.config) setConfig(json.config);
      setPolicyModalOpen(false);
      setFeedback({ type: "success", text: "Library Circulation & Fine Rules updated." });
    }
  };

  const handleSaveMemberUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    const res = await fetch("/api/library/members", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingMember.id,
        maxBooksAllowed: Number(memberMaxBooks) || 3,
        borrowDaysLimit: Number(memberBorrowDays) || 14,
        status: memberStatus,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error || "Failed to update member." });
    } else {
      setEditingMember(null);
      setFeedback({ type: "success", text: "Library membership updated cleanly." });
      await loadLibrary();
    }
  };

  const exportCatalogCSV = () => {
    const headers = [
      "Accession No",
      "Title",
      "Author",
      "ISBN",
      "Category",
      "Rack/Shelf",
      "Total Copies",
      "Available",
      "Price (PKR)",
    ];
    const rows = filteredBooks.map((b) => [
      b.accessionNo,
      b.title,
      b.author,
      b.isbn || "",
      b.category,
      `${b.rackNo || ""}${b.shelfNo ? ` / ${b.shelfNo}` : ""}`,
      b.totalCopies,
      b.availableCopies,
      b.price || 0,
    ]);
    const csv = [
      headers.join(","),
      ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Library_Stock_Catalog.csv`;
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
        title="Library Management System"
        subtitle="Book Inventory, ISBN/Accession Catalog, Student & Faculty Cards, Issue/Return/Renew & Overdue Fine Ledger."
        icon={<Library className="w-6 h-6" />}
        badge={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
            Fine Rate: PKR {config.dailyFineRate}/day
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => openIssueModal()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Issue Book</span>
              </button>
              <button
                type="button"
                onClick={openAddBook}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Book</span>
              </button>
              <button
                type="button"
                onClick={handleSyncMembers}
                disabled={syncingMembers}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingMembers ? "animate-spin" : ""}`} />
                <span>Sync Members</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPolicyDraft(config);
                  setPolicyModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                <span>Rules</span>
              </button>
            </>
          )}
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
          { label: "Total Titles", val: stats.totalTitles, cls: "bg-white border-slate-200 text-slate-900" },
          { label: "Total Copies", val: stats.totalCopies, cls: "bg-blue-50 border-blue-200 text-blue-900" },
          { label: "Available", val: stats.availableCopies, cls: "bg-emerald-50 border-emerald-200 text-emerald-900" },
          { label: "Issued Out", val: stats.activeLoans, cls: "bg-indigo-50 border-indigo-200 text-indigo-900" },
          { label: "Overdue Books", val: stats.overdueCount, cls: "bg-rose-50 border-rose-200 text-rose-900" },
          { label: "Pending Fines", val: `Rs ${stats.pendingFineTotal.toLocaleString()}`, cls: "bg-slate-900 border-slate-900 text-white" },
        ].map((kpi) => (
          <div key={kpi.label} className={`p-3.5 rounded-2xl border shadow-2xs ${kpi.cls}`}>
            <div className="text-[10px] font-black uppercase tracking-wider opacity-75">
              {kpi.label}
            </div>
            <div className="text-xl font-black mt-0.5">{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* Navigation Tabs + Global Search */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1">
          {[
            { id: "CATALOG" as const, label: "Books Catalog", icon: BookOpen },
            { id: "CIRCULATION" as const, label: "Issue / Return / Fines", icon: ArrowLeftRight },
            { id: "MEMBERS" as const, label: "Members & Cards", icon: Users },
            { id: "PRINT" as const, label: "Official Reports & Print", icon: FileText },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer ${
                  activeTab === t.id ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:bg-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Title, Accession, ISBN, Member..."
            className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
          />
        </div>
      </div>

      {/* TAB 1: CATALOG */}
      {activeTab === "CATALOG" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
              >
                <option value="ALL">-- All Categories --</option>
                {BOOK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
              >
                <option value="ALL">-- All Departments --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={downloadBookSampleCSV}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold cursor-pointer"
                  >
                    Sample CSV
                  </button>
                  <label className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CSV</span>
                    <input type="file" accept=".csv" onChange={handleBulkCsvUpload} className="hidden" />
                  </label>
                </>
              )}
              <button
                type="button"
                onClick={exportCatalogCSV}
                className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs font-bold text-slate-400">Loading Library catalog...</div>
          ) : filteredBooks.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No books match your search or filters. Click &ldquo;Add Book&rdquo; or &ldquo;Import CSV&rdquo; to populate catalog.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">Accession &amp; ISBN</th>
                    <th className="p-3">Book Title &amp; Author</th>
                    <th className="p-3">Category / Dept</th>
                    <th className="p-3">Rack / Shelf</th>
                    <th className="p-3 text-center">Copies (Avail / Total)</th>
                    <th className="p-3 text-right">Price</th>
                    {canManage && <th className="p-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredBooks.map((b) => (
                    <tr key={b.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                      <td className="p-3">
                        <div className="font-mono font-black text-indigo-800">{b.accessionNo}</div>
                        {b.isbn && <div className="text-[10px] font-mono text-slate-500">ISBN: {b.isbn}</div>}
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900 text-sm">{b.title}</div>
                        <div className="text-[11px] text-slate-500">
                          By {b.author}
                          {b.edition ? ` • ${b.edition} Ed.` : ""}
                          {b.publisher ? ` • ${b.publisher}` : ""}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                          {b.category}
                        </span>
                        {b.department && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{b.department.name}</div>
                        )}
                      </td>
                      <td className="p-3 font-mono text-xs text-slate-700">
                        {b.rackNo || "—"}
                        {b.shelfNo ? ` / ${b.shelfNo}` : ""}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full font-black text-[11px] ${
                            b.availableCopies > 0
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {b.availableCopies} / {b.totalCopies}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-slate-700">
                        {b.price ? `Rs ${b.price}` : "—"}
                      </td>
                      {canManage && (
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={b.availableCopies < 1}
                              onClick={() => openIssueModal(b.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black disabled:opacity-40 cursor-pointer"
                            >
                              Issue
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditBook(b)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="Edit Book"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBook(b)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="Delete Book"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

      {/* TAB 2: CIRCULATION */}
      {activeTab === "CIRCULATION" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {["ALL", "ISSUED", "OVERDUE", "RETURNED", "LOST"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setIssueStatusFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-black border cursor-pointer ${
                    issueStatusFilter === st
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => openIssueModal()}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Book Issue</span>
              </button>
            )}
          </div>

          {filteredIssues.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No circulation records matching selected filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">Slip &amp; Book</th>
                    <th className="p-3">Borrower (Card No)</th>
                    <th className="p-3 text-center">Issue / Due Date</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-right">Fine (PKR)</th>
                    {canManage && <th className="p-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredIssues.map((iss) => {
                    const borrowerName =
                      iss.member?.student?.user?.name ||
                      iss.member?.faculty?.user?.name ||
                      "Member";
                    const borrowerSub =
                      iss.member?.student?.rollNumber ||
                      iss.member?.faculty?.designation ||
                      iss.member?.memberType;

                    return (
                      <tr key={iss.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                        <td className="p-3">
                          <div className="font-mono text-[10px] font-black text-indigo-700">
                            {iss.issueNumber} • {iss.book.accessionNo}
                          </div>
                          <div className="font-bold text-slate-900">{iss.book.title}</div>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{borrowerName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {iss.member.cardNumber} • {borrowerSub}
                          </div>
                        </td>
                        <td className="p-3 text-center font-mono text-[11px]">
                          <div>Out: {formatDate(iss.issueDate)}</div>
                          <div className={iss.effectiveStatus === "OVERDUE" ? "text-rose-700 font-black" : ""}>
                            Due: {formatDate(iss.dueDate)}
                          </div>
                          {iss.returnDate && (
                            <div className="text-emerald-700">Ret: {formatDate(iss.returnDate)}</div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                              iss.effectiveStatus === "RETURNED"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : iss.effectiveStatus === "OVERDUE"
                                  ? "bg-rose-50 text-rose-800 border-rose-200"
                                  : iss.effectiveStatus === "LOST"
                                    ? "bg-slate-900 text-white border-slate-900"
                                    : "bg-blue-50 text-blue-800 border-blue-200"
                            }`}
                          >
                            {iss.effectiveStatus}
                            {iss.overdueDays > 0 && iss.effectiveStatus === "OVERDUE"
                              ? ` (${iss.overdueDays}d)`
                              : ""}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="font-mono font-black text-slate-900">
                            {iss.effectiveFineAmount > 0 ? `Rs ${iss.effectiveFineAmount}` : "Rs 0"}
                          </div>
                          {iss.effectiveFineAmount > 0 && (
                            <div className="text-[10px] font-bold">
                              {iss.fineWaived ? (
                                <span className="text-amber-600">Waived</span>
                              ) : iss.finePaid ? (
                                <span className="text-emerald-700">Paid ✓</span>
                              ) : (
                                <span className="text-rose-600">
                                  Unpaid{iss.feeId ? " (Challan)" : ""}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        {canManage && (
                          <td className="p-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1">
                              {(iss.status === "ISSUED" || iss.status === "OVERDUE") && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openReturnDialog(iss)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black cursor-pointer"
                                  >
                                    Return
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCirculationQuickAction(iss, "RENEW")}
                                    className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[10px] font-bold cursor-pointer flex items-center gap-0.5"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Renew
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCirculationQuickAction(iss, "MARK_LOST")}
                                    className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold cursor-pointer"
                                  >
                                    Lost
                                  </button>
                                </>
                              )}
                              {iss.effectiveFineAmount > 0 && !iss.finePaid && !iss.fineWaived && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleCirculationQuickAction(iss, "PAY_FINE")}
                                    className="px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    Pay
                                  </button>
                                  {iss.studentId && !iss.feeId && (
                                    <button
                                      type="button"
                                      onClick={() => handleCirculationQuickAction(iss, "POST_FEE")}
                                      className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Fee Challan
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleCirculationQuickAction(iss, "WAIVE_FINE")}
                                    className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-bold cursor-pointer"
                                  >
                                    Waive
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MEMBERS & LIBRARY CARDS */}
      {activeTab === "MEMBERS" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {["ALL", "STUDENT", "FACULTY"].map((mt) => (
                <button
                  key={mt}
                  type="button"
                  onClick={() => setMemberTypeFilter(mt)}
                  className={`px-3 py-1 rounded-lg text-xs font-black border cursor-pointer ${
                    memberTypeFilter === mt
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {mt}
                </button>
              ))}
            </div>
            {canManage && (
              <button
                type="button"
                onClick={handleSyncMembers}
                disabled={syncingMembers}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingMembers ? "animate-spin" : ""}`} />
                <span>Auto-Enroll Students &amp; Faculty</span>
              </button>
            )}
          </div>

          {filteredMembers.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No Library Members enrolled yet. Click &ldquo;Auto-Enroll Students &amp; Faculty&rdquo; above to generate cards cleanly.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">Card No</th>
                    <th className="p-3">Member &amp; Role</th>
                    <th className="p-3">Roll No / Designation &amp; Dept</th>
                    <th className="p-3 text-center">Quota</th>
                    <th className="p-3 text-center">Active / Fines</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                      <td className="p-3 font-mono font-black text-indigo-800">{m.cardNumber}</td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{m.displayName}</div>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {m.memberType}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-bold text-slate-700">{m.identifier}</div>
                        <div className="text-[11px] text-slate-500">{m.affiliation}</div>
                      </td>
                      <td className="p-3 text-center font-bold">
                        {m.maxBooksAllowed} Books / {m.borrowDaysLimit}d
                      </td>
                      <td className="p-3 text-center">
                        <span className="font-black text-slate-900">{m.activeLoans}</span>
                        {m.pendingFines > 0 && (
                          <span className="ml-1.5 text-rose-600 font-black">
                            (Rs {m.pendingFines})
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            m.status === "ACTIVE"
                              ? "bg-emerald-100 text-emerald-800"
                              : m.status === "CLEARED"
                                ? "bg-indigo-100 text-indigo-800"
                                : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPrintMember(m);
                              setPrintMode("CARD");
                              setActiveTab("PRINT");
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Card</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPrintMember(m);
                              setPrintMode("CLEARANCE");
                              setActiveTab("PRINT");
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Clearance
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMember(m);
                                setMemberMaxBooks(String(m.maxBooksAllowed));
                                setMemberBorrowDays(String(m.borrowDaysLimit));
                                setMemberStatus(m.status);
                              }}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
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

      {/* TAB 4 & PRINT AREA */}
      <div className={activeTab === "PRINT" ? "space-y-4" : "hidden print:block"}>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "STOCK" as const, label: "Stock Inventory Register" },
              { id: "OVERDUE" as const, label: "Overdue & Defaulter List" },
              { id: "CARD" as const, label: "Library Card" },
              { id: "CLEARANCE" as const, label: "Clearance Certificate" },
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
            <span>Print Official Document</span>
          </button>
        </div>

        {/* Printable Sheet */}
        {printMode === "CARD" && (printMember || members[0]) ? (
          <div className="bg-white border-2 border-black p-6 max-w-lg mx-auto rounded-2xl print:rounded-none space-y-4 font-sans">
            {(() => {
              const target = printMember || members[0];
              return (
                <>
                  <div className="flex items-center justify-between border-b-2 border-black pb-2">
                    <div>
                      <div className="text-sm font-black uppercase">{collegeName}</div>
                      <div className="text-xs font-bold uppercase text-indigo-800 print:text-black">
                        OFFICIAL LIBRARY MEMBERSHIP CARD
                      </div>
                    </div>
                    {collegeLogo && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={collegeLogo} alt="Logo" className="w-11 h-11 object-contain" />
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Card Number</div>
                      <div className="font-mono font-black text-base">{target.cardNumber}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Category</div>
                      <div className="font-black">{target.memberType}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Member Name</div>
                      <div className="font-bold">{target.displayName}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">ID / Roll No</div>
                      <div className="font-mono font-bold">{target.identifier}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Program / Dept</div>
                      <div className="font-semibold">{target.affiliation || "General"}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Borrow Quota</div>
                      <div className="font-bold">
                        {target.maxBooksAllowed} Books / {target.borrowDaysLimit} Days
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between items-end pt-6 text-[11px] font-bold">
                    <div>Valid Until: {formatDate(target.validUntil)}</div>
                    <div className="text-center">
                      <div className="border-b border-black w-32 h-5" />
                      <div>Chief Librarian</div>
                    </div>
                  </div>
                  <IALPrintFooter compact />
                </>
              );
            })()}
          </div>
        ) : printMode === "CLEARANCE" && (printMember || members[0]) ? (
          <div className="bg-white border-2 border-black p-8 max-w-3xl mx-auto rounded-2xl print:rounded-none space-y-5 font-serif">
            {(() => {
              const target = printMember || members[0];
              const cleanClear = target.activeLoans === 0 && target.pendingFines === 0;
              return (
                <>
                  <div className="text-center border-b-2 border-black pb-3">
                    <div className="text-lg font-black uppercase">{collegeName}</div>
                    {collegeTagline && <div className="text-xs uppercase">{collegeTagline}</div>}
                    <div className="text-base font-black underline mt-1">
                      LIBRARY NO-DUES / CLEARANCE CERTIFICATE
                    </div>
                  </div>
                  <div className="text-sm leading-relaxed space-y-3 font-sans">
                    <p>
                      This is to certify that <strong>{target.displayName}</strong> (Library Card:{" "}
                      <span className="font-mono font-bold">{target.cardNumber}</span>, ID/Roll No:{" "}
                      <span className="font-mono font-bold">{target.identifier}</span>,{" "}
                      {target.affiliation || "Campus Member"}) has{" "}
                      <strong>{target.activeLoans} unreturned book(s)</strong> and{" "}
                      <strong>PKR {target.pendingFines} pending fine(s)</strong> as of{" "}
                      {new Date().toLocaleDateString("en-GB")}.
                    </p>
                    <div
                      className={`p-3 border rounded-xl font-black text-center ${
                        cleanClear
                          ? "border-emerald-600 bg-emerald-50 text-emerald-900 print:border-black print:bg-white print:text-black"
                          : "border-rose-600 bg-rose-50 text-rose-900"
                      }`}
                    >
                      {cleanClear
                        ? "STATUS: CLEARED — NO LIBRARY BOOKS OR FINES OUTSTANDING"
                        : `HOLD: CLEARANCE BLOCKED — ${target.activeLoans} BOOK(S) & PKR ${target.pendingFines} FINE PENDING`}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-10 pt-12 text-center text-xs font-sans font-bold">
                    <div>
                      <div className="border-b border-black w-48 mx-auto h-6" />
                      <div>Chief Librarian Signature &amp; Stamp</div>
                    </div>
                    <div>
                      <div className="border-b border-black w-48 mx-auto h-6" />
                      <div>Principal / Accounts Counter-Sign</div>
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
                {printMode === "OVERDUE"
                  ? "LIBRARY OVERDUE & PENDING FINE DEFAULTER REGISTER"
                  : "OFFICIAL COLLEGE LIBRARY STOCK & CATALOG REGISTER"}
              </div>
              <div className="text-xs font-sans">
                Printed: {new Date().toLocaleDateString("en-GB")}
              </div>
            </div>

            {printMode === "OVERDUE" ? (
              <table className="w-full border-collapse border border-black text-xs font-sans">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-black p-2">#</th>
                    <th className="border border-black p-2 text-left">Borrower &amp; Card</th>
                    <th className="border border-black p-2 text-left">Book Title</th>
                    <th className="border border-black p-2">Due Date</th>
                    <th className="border border-black p-2">Days Late</th>
                    <th className="border border-black p-2 text-right">Pending Fine</th>
                  </tr>
                </thead>
                <tbody>
                  {issues
                    .filter(
                      (i) =>
                        i.effectiveStatus === "OVERDUE" ||
                        (!i.finePaid && !i.fineWaived && i.effectiveFineAmount > 0)
                    )
                    .map((i, idx) => (
                      <tr key={i.id}>
                        <td className="border border-black p-2 text-center">{idx + 1}</td>
                        <td className="border border-black p-2">
                          {i.member?.student?.user?.name || i.member?.faculty?.user?.name} ({i.member.cardNumber})
                        </td>
                        <td className="border border-black p-2">
                          {i.book.title} ({i.book.accessionNo})
                        </td>
                        <td className="border border-black p-2 text-center">{formatDate(i.dueDate)}</td>
                        <td className="border border-black p-2 text-center">{i.overdueDays}</td>
                        <td className="border border-black p-2 text-right font-bold">
                          Rs {i.effectiveFineAmount}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse border border-black text-xs font-sans">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-black p-2">#</th>
                    <th className="border border-black p-2 text-left">Accession No</th>
                    <th className="border border-black p-2 text-left">Book Title &amp; Author</th>
                    <th className="border border-black p-2">Category</th>
                    <th className="border border-black p-2">Rack</th>
                    <th className="border border-black p-2 text-center">Avail / Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBooks.map((b, idx) => (
                    <tr key={b.id}>
                      <td className="border border-black p-2 text-center">{idx + 1}</td>
                      <td className="border border-black p-2 font-mono">{b.accessionNo}</td>
                      <td className="border border-black p-2">
                        <strong>{b.title}</strong> — {b.author}
                      </td>
                      <td className="border border-black p-2 text-center">{b.category}</td>
                      <td className="border border-black p-2 text-center">{b.rackNo || "—"}</td>
                      <td className="border border-black p-2 text-center">
                        {b.availableCopies} / {b.totalCopies}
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

      {/* ADD / EDIT BOOK MODAL */}
      {bookModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">
                {bookForm.id ? "Edit Library Book" : "Add New Book to Catalog"}
              </h3>
              <button type="button" onClick={() => setBookModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveBook} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Book Title *</label>
                  <input
                    required
                    value={bookForm.title}
                    onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Author *</label>
                  <input
                    required
                    value={bookForm.author}
                    onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Accession No (Leave blank to auto-generate)
                  </label>
                  <input
                    value={bookForm.accessionNo}
                    onChange={(e) => setBookForm({ ...bookForm, accessionNo: e.target.value })}
                    placeholder="e.g. LIB-2026-001"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">ISBN</label>
                  <input
                    value={bookForm.isbn}
                    onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Category</label>
                  <select
                    value={bookForm.category}
                    onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    {BOOK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Department</label>
                  <select
                    value={bookForm.departmentId}
                    onChange={(e) => setBookForm({ ...bookForm, departmentId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">-- General Library --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Publisher / Edition</label>
                  <input
                    value={bookForm.publisher}
                    onChange={(e) => setBookForm({ ...bookForm, publisher: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Rack No</label>
                    <input
                      value={bookForm.rackNo}
                      onChange={(e) => setBookForm({ ...bookForm, rackNo: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Shelf</label>
                    <input
                      value={bookForm.shelfNo}
                      onChange={(e) => setBookForm({ ...bookForm, shelfNo: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Total Copies</label>
                  <input
                    type="number"
                    min={1}
                    value={bookForm.totalCopies}
                    onChange={(e) => setBookForm({ ...bookForm, totalCopies: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Book Price (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={bookForm.price}
                    onChange={(e) => setBookForm({ ...bookForm, price: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBook}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {savingBook ? "Saving..." : "Save Book"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ISSUE BOOK MODAL */}
      {issueModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-emerald-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Issue Library Book</h3>
              <button type="button" onClick={() => setIssueModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleIssueSubmit} className="p-6 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Select Available Book *</label>
                <select
                  required
                  value={issueBookId}
                  onChange={(e) => setIssueBookId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="">-- Choose Book --</option>
                  {books
                    .filter((b) => b.availableCopies > 0)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        [{b.accessionNo}] {b.title} ({b.availableCopies} avail.)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Select Member (Student / Faculty) *
                </label>
                <select
                  required
                  value={issueMemberId}
                  onChange={(e) => setIssueMemberId(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="">-- Choose Library Member --</option>
                  {members
                    .filter((m) => m.status === "ACTIVE")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.cardNumber}) — {m.activeLoans}/{m.maxBooksAllowed} Books
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Custom Due Date (Optional — defaults to Member Loan Limit)
                </label>
                <input
                  type="date"
                  value={issueDueDate}
                  onChange={(e) => setIssueDueDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Remarks</label>
                <input
                  value={issueRemarks}
                  onChange={(e) => setIssueRemarks(e.target.value)}
                  placeholder="Condition note at issue..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIssueModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={issuingBook}
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {issuingBook ? "Issuing..." : "Confirm Issue"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RETURN BOOK MODAL */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Return Book &amp; Fine Settlement</h3>
              <button type="button" onClick={() => setReturnTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="font-black text-slate-900">{returnTarget.book.title}</div>
                <div className="text-slate-600">
                  Overdue: <strong>{returnTarget.overdueDays} day(s)</strong> (Rate: Rs {returnTarget.dailyFineRate}/day)
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Fine / Damage Amount (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={returnFineInput}
                  onChange={(e) => setReturnFineInput(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={returnFinePaid}
                  onChange={(e) => setReturnFinePaid(e.target.checked)}
                />
                <span>Fine Paid / Settled at Desk</span>
              </label>
              {returnTarget.studentId && (
                <label className="flex items-center gap-2 font-bold text-indigo-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={returnPostFee}
                    onChange={(e) => setReturnPostFee(e.target.checked)}
                  />
                  <span>Generate College Fee Challan for Fine</span>
                </label>
              )}
              <div>
                <label className="block font-bold text-slate-600 mb-1">Return Condition Note</label>
                <input
                  value={returnRemarks}
                  onChange={(e) => setReturnRemarks(e.target.value)}
                  placeholder="Good condition / binding note..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setReturnTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={processingReturn}
                  onClick={handleProcessReturn}
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {processingReturn ? "Processing..." : "Confirm Return"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIBRARY RULES MODAL */}
      {policyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Library Circulation &amp; Fine Rules</h3>
              <button type="button" onClick={() => setPolicyModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveConfig} className="p-6 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Student Max Books</label>
                  <input
                    type="number"
                    min={1}
                    value={policyDraft.studentMaxBooks}
                    onChange={(e) =>
                      setPolicyDraft({ ...policyDraft, studentMaxBooks: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Student Loan Days</label>
                  <input
                    type="number"
                    min={1}
                    value={policyDraft.studentBorrowDays}
                    onChange={(e) =>
                      setPolicyDraft({ ...policyDraft, studentBorrowDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Faculty Max Books</label>
                  <input
                    type="number"
                    min={1}
                    value={policyDraft.facultyMaxBooks}
                    onChange={(e) =>
                      setPolicyDraft({ ...policyDraft, facultyMaxBooks: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Faculty Loan Days</label>
                  <input
                    type="number"
                    min={1}
                    value={policyDraft.facultyBorrowDays}
                    onChange={(e) =>
                      setPolicyDraft({ ...policyDraft, facultyBorrowDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Daily Overdue Fine (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={policyDraft.dailyFineRate}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, dailyFineRate: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setPolicyModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                >
                  Save Rules
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MEMBER MODAL */}
      {editingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-base">Manage Library Membership</h3>
              <button type="button" onClick={() => setEditingMember(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMemberUpdate} className="p-6 space-y-3 text-xs">
              <div className="font-black text-slate-900">
                {editingMember.displayName} ({editingMember.cardNumber})
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Max Books Quota</label>
                  <input
                    type="number"
                    min={1}
                    value={memberMaxBooks}
                    onChange={(e) => setMemberMaxBooks(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Borrow Days Limit</label>
                  <input
                    type="number"
                    min={1}
                    value={memberBorrowDays}
                    onChange={(e) => setMemberBorrowDays(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Membership Status</label>
                <select
                  value={memberStatus}
                  onChange={(e) =>
                    setMemberStatus(e.target.value as "ACTIVE" | "SUSPENDED" | "CLEARED")
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="CLEARED">CLEARED (Issued No-Dues)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-black cursor-pointer"
                >
                  Save Member
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
