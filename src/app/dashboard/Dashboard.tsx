"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDate, formatHours } from "@/lib/utils";
import OvertimeCharts from "./OvertimeCharts";
import ReviewModal from "./ReviewModal";

interface OvertimeEntry {
  id: string;
  employeeName: string;
  dateWorked: string;
  startTime: string | null;
  endTime: string | null;
  totalHours: number;
  reason: string;
  jiraTicket: string;
  status: "PENDING" | "REVIEWED" | "APPROVED" | "REJECTED";
  reviewedAt: string | null;
  managerComment: string | null;
  createdAt: string;
  employee: { team: string; department: string };
  reviewedBy: { email: string } | null;
}

interface Stats {
  weekHours: number;
  monthHours: number;
  totalSubmissions: number;
  pendingCount: number;
  byEmployee: { employeeId: string; employeeName: string; totalHours: number }[];
  byWeek: { week: string; totalHours: number }[];
}

interface Employee {
  id: string;
  name: string;
  team: string;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  REVIEWED: "bg-blue-50 text-blue-700 border-blue-200",
  APPROVED: "bg-green-50 text-green-700 border-green-200",
  REJECTED: "bg-red-50 text-red-700 border-red-200",
};

export default function Dashboard() {
  const [entries, setEntries] = useState<OvertimeEntry[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedEntry, setSelectedEntry] = useState<OvertimeEntry | null>(null);

  const [filters, setFilters] = useState({
    employeeId: "",
    dateFrom: "",
    dateTo: "",
    jiraTicket: "",
    status: "ALL",
    team: "",
  });

  const limit = 20;

  const buildQuery = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (filters.employeeId) p.set("employeeId", filters.employeeId);
    if (filters.dateFrom) p.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) p.set("dateTo", filters.dateTo);
    if (filters.jiraTicket) p.set("jiraTicket", filters.jiraTicket);
    if (filters.status && filters.status !== "ALL") p.set("status", filters.status);
    if (filters.team) p.set("team", filters.team);
    return p.toString();
  }, [filters, page]);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/overtime?${buildQuery()}`);
      const data = await res.json();
      setEntries(data.entries);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  useEffect(() => {
    fetch("/api/overtime/stats").then((r) => r.json()).then(setStats);
    fetch("/api/employees").then((r) => r.json()).then(setEmployees);
  }, []);

  function handleFilterChange(key: string, value: string) {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }

  function handleExport() {
    const p = new URLSearchParams();
    if (filters.employeeId) p.set("employeeId", filters.employeeId);
    if (filters.dateFrom) p.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) p.set("dateTo", filters.dateTo);
    if (filters.jiraTicket) p.set("jiraTicket", filters.jiraTicket);
    if (filters.status && filters.status !== "ALL") p.set("status", filters.status);
    if (filters.team) p.set("team", filters.team);
    window.location.href = `/api/export?${p.toString()}`;
  }

  function handleReviewComplete() {
    setSelectedEntry(null);
    fetchEntries();
    fetch("/api/overtime/stats").then((r) => r.json()).then(setStats);
  }

  const uniqueTeams = [...new Set(employees.map((e) => e.team))].sort();
  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Overtime Dashboard</h1>
          <p className="text-sm text-gray-500 mt-0.5">Review and manage overtime submissions</p>
        </div>
        <button
          onClick={handleExport}
          className="flex items-center gap-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium px-3 py-2 rounded-lg transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          Export CSV
        </button>
      </div>

      {/* KPI Cards */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Hours this week"
            value={formatHours(stats.weekHours)}
            icon="clock"
            color="blue"
          />
          <KpiCard
            label="Hours this month"
            value={formatHours(stats.monthHours)}
            icon="calendar"
            color="indigo"
          />
          <KpiCard
            label="Total submissions"
            value={stats.totalSubmissions.toLocaleString()}
            icon="list"
            color="gray"
          />
          <KpiCard
            label="Pending review"
            value={stats.pendingCount.toLocaleString()}
            icon="alert"
            color={stats.pendingCount > 0 ? "amber" : "green"}
          />
        </div>
      )}

      {/* Charts */}
      {stats && (
        <OvertimeCharts byEmployee={stats.byEmployee} byWeek={stats.byWeek} />
      )}

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <select
            value={filters.employeeId}
            onChange={(e) => handleFilterChange("employeeId", e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All employees</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>

          <select
            value={filters.team}
            onChange={(e) => handleFilterChange("team", e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All teams</option>
            {uniqueTeams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => handleFilterChange("dateFrom", e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="From date"
          />

          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => handleFilterChange("dateTo", e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="To date"
          />

          <input
            type="text"
            value={filters.jiraTicket}
            onChange={(e) => handleFilterChange("jiraTicket", e.target.value.toUpperCase())}
            placeholder="Jira ticket"
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <select
            value={filters.status}
            onChange={(e) => handleFilterChange("status", e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="REVIEWED">Reviewed</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>

        {/* Active filter count + clear */}
        {Object.values(filters).some((v) => v && v !== "ALL") && (
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100">
            <span className="text-xs text-gray-500">{total} results</span>
            <button
              onClick={() => {
                setFilters({ employeeId: "", dateFrom: "", dateTo: "", jiraTicket: "", status: "ALL", team: "" });
                setPage(1);
              }}
              className="text-xs text-blue-600 hover:text-blue-800"
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-gray-400 text-sm">Loading…</div>
        ) : entries.length === 0 ? (
          <div className="p-12 text-center text-gray-400 text-sm">No entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  {["Employee", "Team", "Date", "Hours", "Jira Ticket", "Reason", "Status", "Submitted", ""].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 font-medium text-gray-900 whitespace-nowrap">{entry.employeeName}</td>
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{entry.employee.team}</td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{formatDate(entry.dateWorked)}</td>
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap font-medium">{formatHours(Number(entry.totalHours))}</td>
                    <td className="px-4 py-3 font-mono text-gray-700 whitespace-nowrap">{entry.jiraTicket}</td>
                    <td className="px-4 py-3 text-gray-500 max-w-xs">
                      <span className="line-clamp-2">{entry.reason}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${STATUS_COLORS[entry.status]}`}>
                        {entry.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap text-xs">{formatDate(entry.createdAt)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedEntry(entry)}
                        className="text-blue-600 hover:text-blue-800 text-xs font-medium"
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-200">
            <p className="text-xs text-gray-500">
              Showing {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={page === 1}
                className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
              >
                Previous
              </button>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page === totalPages}
                className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Review modal */}
      {selectedEntry && (
        <ReviewModal
          entry={selectedEntry}
          onClose={() => setSelectedEntry(null)}
          onSuccess={handleReviewComplete}
        />
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string;
  icon: "clock" | "calendar" | "list" | "alert";
  color: "blue" | "indigo" | "gray" | "amber" | "green";
}) {
  const colorMap = {
    blue: "bg-blue-50 text-blue-600",
    indigo: "bg-indigo-50 text-indigo-600",
    gray: "bg-gray-100 text-gray-600",
    amber: "bg-amber-50 text-amber-600",
    green: "bg-green-50 text-green-600",
  };

  const icons = {
    clock: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    calendar: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    ),
    list: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
    ),
    alert: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      </svg>
    ),
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
          <p className="text-2xl font-semibold text-gray-900 mt-1">{value}</p>
        </div>
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${colorMap[color]}`}>
          {icons[icon]}
        </div>
      </div>
    </div>
  );
}
