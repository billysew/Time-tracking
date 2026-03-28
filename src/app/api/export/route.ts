import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { escapeCsvValue, formatDate, formatHours } from "@/lib/utils";
import { Prisma } from "@prisma/client";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const isManager =
    session.user.role === "MANAGER" || session.user.role === "ADMIN";

  if (!isManager) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const where: Prisma.OvertimeEntryWhereInput = {};

  const employeeId = searchParams.get("employeeId");
  const jiraTicket = searchParams.get("jiraTicket");
  const status = searchParams.get("status");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const team = searchParams.get("team");

  if (employeeId) where.employeeId = employeeId;
  if (jiraTicket) where.jiraTicket = { contains: jiraTicket, mode: "insensitive" };
  if (status && status !== "ALL") where.status = status as "PENDING" | "REVIEWED" | "APPROVED" | "REJECTED";
  if (dateFrom || dateTo) {
    where.dateWorked = {};
    if (dateFrom) (where.dateWorked as Prisma.DateTimeFilter).gte = new Date(dateFrom);
    if (dateTo) (where.dateWorked as Prisma.DateTimeFilter).lte = new Date(dateTo);
  }
  if (team) {
    where.employee = { team };
  }

  const entries = await prisma.overtimeEntry.findMany({
    where,
    include: {
      employee: { select: { team: true, department: true } },
      reviewedBy: { select: { email: true } },
    },
    orderBy: { dateWorked: "desc" },
  });

  const headers = [
    "ID",
    "Employee Name",
    "Team",
    "Department",
    "Date Worked",
    "Start Time",
    "End Time",
    "Total Hours",
    "Reason",
    "Jira Ticket",
    "Status",
    "Reviewed By",
    "Reviewed At",
    "Manager Comment",
    "Created At",
  ];

  const rows = entries.map((e) => [
    e.id,
    e.employeeName,
    e.employee.team,
    e.employee.department,
    formatDate(e.dateWorked),
    e.startTime ?? "",
    e.endTime ?? "",
    formatHours(Number(e.totalHours)),
    e.reason,
    e.jiraTicket,
    e.status,
    e.reviewedBy?.email ?? "",
    e.reviewedAt ? formatDate(e.reviewedAt) : "",
    e.managerComment ?? "",
    formatDate(e.createdAt),
  ]);

  const csv = [
    headers.map(escapeCsvValue).join(","),
    ...rows.map((row) => row.map(escapeCsvValue).join(",")),
  ].join("\n");

  const filename = `overtime-export-${new Date().toISOString().split("T")[0]}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
