"use client";

import { useEffect, useState } from "react";
import { overtimeSchema, type OvertimeFormData } from "@/lib/validations";
import { calculateHours } from "@/lib/utils";
import { z } from "zod";

interface Employee {
  id: string;
  name: string;
  team: string;
  department: string;
}

interface OvertimeFormProps {
  userEmployeeId: string | null;
  isManager: boolean;
}

type FormErrors = Partial<Record<keyof OvertimeFormData | "root", string>>;

const today = new Date().toISOString().split("T")[0];

export default function OvertimeForm({ userEmployeeId, isManager }: OvertimeFormProps) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  const [form, setForm] = useState<{
    employeeId: string;
    dateWorked: string;
    startTime: string;
    endTime: string;
    totalHours: string;
    useTimeRange: boolean;
    reason: string;
    jiraTicket: string;
  }>({
    employeeId: userEmployeeId ?? "",
    dateWorked: today,
    startTime: "",
    endTime: "",
    totalHours: "",
    useTimeRange: true,
    reason: "",
    jiraTicket: "",
  });

  useEffect(() => {
    fetch("/api/employees")
      .then((r) => r.json())
      .then((data) => {
        setEmployees(data);
        // Pre-select employee if bound to user
        if (!isManager && userEmployeeId) {
          setForm((f) => ({ ...f, employeeId: userEmployeeId }));
        }
      })
      .finally(() => setLoadingEmployees(false));
  }, [isManager, userEmployeeId]);

  // Auto-calculate hours when start/end change
  useEffect(() => {
    if (form.useTimeRange && form.startTime && form.endTime) {
      const [startH, startM] = form.startTime.split(":").map(Number);
      const [endH, endM] = form.endTime.split(":").map(Number);
      if (endH * 60 + endM > startH * 60 + startM) {
        const calculated = calculateHours(form.startTime, form.endTime);
        setForm((f) => ({ ...f, totalHours: String(calculated) }));
      }
    }
  }, [form.startTime, form.endTime, form.useTimeRange]);

  function set(field: string, value: string | boolean) {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});

    const payload: OvertimeFormData = {
      employeeId: form.employeeId,
      dateWorked: form.dateWorked,
      startTime: form.useTimeRange ? form.startTime : undefined,
      endTime: form.useTimeRange ? form.endTime : undefined,
      totalHours: form.useTimeRange
        ? undefined
        : form.totalHours
        ? Number(form.totalHours)
        : undefined,
      reason: form.reason,
      jiraTicket: form.jiraTicket,
    };

    const parsed = overtimeSchema.safeParse(payload);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const fieldErrors: FormErrors = {};
      for (const [k, v] of Object.entries(flat)) {
        if (v?.[0]) fieldErrors[k as keyof OvertimeFormData] = v[0];
      }
      setErrors(fieldErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/overtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      if (!res.ok) {
        const body = await res.json();
        if (body.issues) {
          const fieldErrors: FormErrors = {};
          for (const [k, v] of Object.entries(body.issues as Record<string, string[]>)) {
            if (v?.[0]) fieldErrors[k as keyof OvertimeFormData] = v[0];
          }
          setErrors(fieldErrors);
        } else {
          setErrors({ root: body.error ?? "Submission failed. Please try again." });
        }
        return;
      }

      setSuccess(true);
      // Reset form (keep employee and date)
      setForm((f) => ({
        ...f,
        startTime: "",
        endTime: "",
        totalHours: "",
        reason: "",
        jiraTicket: "",
      }));
    } catch {
      setErrors({ root: "Network error. Please try again." });
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center">
        <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg className="w-6 h-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold text-gray-900 mb-1">Overtime logged successfully</h2>
        <p className="text-sm text-gray-500 mb-6">
          Your entry has been submitted and is pending manager review.
        </p>
        <button
          onClick={() => setSuccess(false)}
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          Log another entry
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="bg-white rounded-2xl border border-gray-200 shadow-sm divide-y divide-gray-100">
      {/* Employee */}
      <div className="p-6 space-y-4">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Employee Details</h2>

        <div>
          <label htmlFor="employee" className="block text-sm font-medium text-gray-700 mb-1">
            Employee <span className="text-red-500">*</span>
          </label>
          {loadingEmployees ? (
            <div className="h-9 bg-gray-100 rounded-lg animate-pulse" />
          ) : (
            <select
              id="employee"
              value={form.employeeId}
              onChange={(e) => set("employeeId", e.target.value)}
              disabled={!isManager && !!userEmployeeId}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-500"
            >
              <option value="">Select employee…</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} — {emp.team}
                </option>
              ))}
            </select>
          )}
          {errors.employeeId && <p className="text-red-600 text-xs mt-1">{errors.employeeId}</p>}
        </div>

        <div>
          <label htmlFor="dateWorked" className="block text-sm font-medium text-gray-700 mb-1">
            Date worked <span className="text-red-500">*</span>
          </label>
          <input
            id="dateWorked"
            type="date"
            value={form.dateWorked}
            max={today}
            onChange={(e) => set("dateWorked", e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {errors.dateWorked && <p className="text-red-600 text-xs mt-1">{errors.dateWorked}</p>}
        </div>
      </div>

      {/* Time */}
      <div className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Hours Worked</h2>
          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => set("useTimeRange", true)}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                form.useTimeRange ? "bg-blue-100 text-blue-700" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Start / End time
            </button>
            <button
              type="button"
              onClick={() => set("useTimeRange", false)}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                !form.useTimeRange ? "bg-blue-100 text-blue-700" : "text-gray-500 hover:text-gray-700"
              }`}
            >
              Total hours
            </button>
          </div>
        </div>

        {form.useTimeRange ? (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="startTime" className="block text-sm font-medium text-gray-700 mb-1">
                Start time <span className="text-red-500">*</span>
              </label>
              <input
                id="startTime"
                type="time"
                value={form.startTime}
                onChange={(e) => set("startTime", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {errors.startTime && <p className="text-red-600 text-xs mt-1">{errors.startTime}</p>}
            </div>
            <div>
              <label htmlFor="endTime" className="block text-sm font-medium text-gray-700 mb-1">
                End time <span className="text-red-500">*</span>
              </label>
              <input
                id="endTime"
                type="time"
                value={form.endTime}
                onChange={(e) => set("endTime", e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {errors.endTime && <p className="text-red-600 text-xs mt-1">{errors.endTime}</p>}
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="totalHours" className="block text-sm font-medium text-gray-700 mb-1">
              Total hours <span className="text-red-500">*</span>
            </label>
            <input
              id="totalHours"
              type="number"
              step="0.25"
              min="0.25"
              max="24"
              value={form.totalHours}
              onChange={(e) => set("totalHours", e.target.value)}
              placeholder="e.g. 2.5"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {errors.totalHours && <p className="text-red-600 text-xs mt-1">{errors.totalHours}</p>}
          </div>
        )}

        {form.useTimeRange && form.totalHours && (
          <p className="text-sm text-blue-600 font-medium">
            Calculated: {form.totalHours} hours
          </p>
        )}
      </div>

      {/* Details */}
      <div className="p-6 space-y-4">
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Work Details</h2>

        <div>
          <label htmlFor="jiraTicket" className="block text-sm font-medium text-gray-700 mb-1">
            Jira ticket <span className="text-red-500">*</span>
          </label>
          <input
            id="jiraTicket"
            type="text"
            value={form.jiraTicket}
            onChange={(e) => set("jiraTicket", e.target.value.toUpperCase())}
            placeholder="e.g. PROJ-1234"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {errors.jiraTicket && <p className="text-red-600 text-xs mt-1">{errors.jiraTicket}</p>}
          <p className="text-xs text-gray-400 mt-1">Format: PROJECT-123</p>
        </div>

        <div>
          <label htmlFor="reason" className="block text-sm font-medium text-gray-700 mb-1">
            Reason for overtime <span className="text-red-500">*</span>
          </label>
          <textarea
            id="reason"
            rows={4}
            value={form.reason}
            onChange={(e) => set("reason", e.target.value)}
            placeholder="Describe the work that required overtime…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
          <div className="flex justify-between mt-1">
            {errors.reason ? (
              <p className="text-red-600 text-xs">{errors.reason}</p>
            ) : (
              <span />
            )}
            <p className="text-xs text-gray-400">{form.reason.length} / 1000</p>
          </div>
        </div>
      </div>

      {/* Submit */}
      <div className="p-6">
        {errors.root && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg mb-4">
            {errors.root}
          </div>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-medium py-2.5 px-4 rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          {submitting ? "Submitting…" : "Submit overtime entry"}
        </button>
      </div>
    </form>
  );
}
