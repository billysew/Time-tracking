"use client";

import { useState } from "react";
import { formatDate, formatHours } from "@/lib/utils";

interface Entry {
  id: string;
  employeeName: string;
  dateWorked: string;
  startTime: string | null;
  endTime: string | null;
  totalHours: number;
  reason: string;
  jiraTicket: string;
  status: string;
  managerComment: string | null;
  createdAt: string;
  employee: { team: string; department: string };
}

interface ReviewModalProps {
  entry: Entry;
  onClose: () => void;
  onSuccess: () => void;
}

export default function ReviewModal({ entry, onClose, onSuccess }: ReviewModalProps) {
  const [status, setStatus] = useState<"REVIEWED" | "APPROVED" | "REJECTED">("REVIEWED");
  const [comment, setComment] = useState(entry.managerComment ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch(`/api/overtime/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, managerComment: comment }),
      });

      if (!res.ok) {
        const body = await res.json();
        setError(body.error ?? "Failed to update entry");
        return;
      }

      onSuccess();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">Review Overtime Entry</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Entry details */}
        <div className="p-6 space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-gray-500">Employee</dt>
              <dd className="font-medium text-gray-900">{entry.employeeName}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Team</dt>
              <dd className="font-medium text-gray-900">{entry.employee.team}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Date worked</dt>
              <dd className="font-medium text-gray-900">{formatDate(entry.dateWorked)}</dd>
            </div>
            <div>
              <dt className="text-gray-500">Total hours</dt>
              <dd className="font-medium text-gray-900">{formatHours(Number(entry.totalHours))}</dd>
            </div>
            {entry.startTime && (
              <div>
                <dt className="text-gray-500">Start time</dt>
                <dd className="font-medium text-gray-900">{entry.startTime}</dd>
              </div>
            )}
            {entry.endTime && (
              <div>
                <dt className="text-gray-500">End time</dt>
                <dd className="font-medium text-gray-900">{entry.endTime}</dd>
              </div>
            )}
            <div className="col-span-2">
              <dt className="text-gray-500">Jira ticket</dt>
              <dd className="font-medium text-gray-900 font-mono">{entry.jiraTicket}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-gray-500">Reason</dt>
              <dd className="text-gray-900 mt-1 bg-gray-50 rounded-lg p-3 text-sm leading-relaxed">{entry.reason}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-gray-500">Submitted</dt>
              <dd className="font-medium text-gray-900">{formatDate(entry.createdAt)}</dd>
            </div>
          </dl>

          {/* Review form */}
          <form onSubmit={handleSubmit} className="space-y-4 pt-4 border-t border-gray-100">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Decision</label>
              <div className="flex gap-2">
                {(["REVIEWED", "APPROVED", "REJECTED"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(s)}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                      status === s
                        ? s === "APPROVED"
                          ? "bg-green-600 text-white border-green-600"
                          : s === "REJECTED"
                          ? "bg-red-600 text-white border-red-600"
                          : "bg-blue-600 text-white border-blue-600"
                        : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="comment" className="block text-sm font-medium text-gray-700 mb-1">
                Manager comment <span className="text-gray-400 font-normal">(optional)</span>
              </label>
              <textarea
                id="comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add a note for the record…"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">
                {error}
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2 px-4 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-sm font-medium transition-colors"
              >
                {submitting ? "Saving…" : "Save review"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
