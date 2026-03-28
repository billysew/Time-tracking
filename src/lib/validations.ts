import { z } from "zod";

export const JIRA_TICKET_REGEX = /^[A-Z][A-Z0-9]+-\d+$/;

export const overtimeSchema = z
  .object({
    employeeId: z.string().min(1, "Employee is required"),
    dateWorked: z.string().min(1, "Date is required"),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    totalHours: z.coerce
      .number()
      .positive("Total hours must be positive")
      .max(24, "Cannot exceed 24 hours")
      .optional(),
    reason: z
      .string()
      .min(10, "Reason must be at least 10 characters")
      .max(1000, "Reason must be under 1000 characters"),
    jiraTicket: z
      .string()
      .toUpperCase()
      .regex(JIRA_TICKET_REGEX, "Jira ticket must be in format PROJECT-123"),
  })
  .superRefine((data, ctx) => {
    const hasTimeRange = data.startTime && data.endTime;
    const hasTotalHours = data.totalHours !== undefined && data.totalHours > 0;

    if (!hasTimeRange && !hasTotalHours) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either start/end times or total hours",
        path: ["totalHours"],
      });
    }

    if (hasTimeRange) {
      const [startH, startM] = data.startTime!.split(":").map(Number);
      const [endH, endM] = data.endTime!.split(":").map(Number);
      const startMinutes = startH * 60 + startM;
      const endMinutes = endH * 60 + endM;

      if (endMinutes <= startMinutes) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "End time must be after start time",
          path: ["endTime"],
        });
      }
    }
  });

export type OvertimeFormData = z.infer<typeof overtimeSchema>;

export const reviewSchema = z.object({
  entryId: z.string().min(1),
  status: z.enum(["REVIEWED", "APPROVED", "REJECTED"]),
  managerComment: z.string().max(500).optional(),
});

export type ReviewFormData = z.infer<typeof reviewSchema>;
