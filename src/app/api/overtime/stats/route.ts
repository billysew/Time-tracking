import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getWeekRange, getMonthRange } from "@/lib/utils";

export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const isManager =
    session.user.role === "MANAGER" || session.user.role === "ADMIN";

  if (!isManager) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { start: weekStart, end: weekEnd } = getWeekRange();
  const { start: monthStart, end: monthEnd } = getMonthRange();

  const [
    weekResult,
    monthResult,
    totalSubmissions,
    pendingCount,
    byEmployee,
    byWeek,
  ] = await Promise.all([
    // Total hours this week
    prisma.overtimeEntry.aggregate({
      _sum: { totalHours: true },
      where: { dateWorked: { gte: weekStart, lte: weekEnd } },
    }),
    // Total hours this month
    prisma.overtimeEntry.aggregate({
      _sum: { totalHours: true },
      where: { dateWorked: { gte: monthStart, lte: monthEnd } },
    }),
    // Total submissions
    prisma.overtimeEntry.count(),
    // Pending reviews
    prisma.overtimeEntry.count({ where: { status: "PENDING" } }),
    // Hours by employee (top 10)
    prisma.overtimeEntry.groupBy({
      by: ["employeeId", "employeeName"],
      _sum: { totalHours: true },
      orderBy: { _sum: { totalHours: "desc" } },
      take: 10,
    }),
    // Hours by week (last 12 weeks)
    prisma.$queryRaw<{ week: Date; total_hours: number }[]>`
      SELECT
        DATE_TRUNC('week', date_worked) AS week,
        SUM(total_hours)::float AS total_hours
      FROM overtime_entries
      WHERE date_worked >= NOW() - INTERVAL '12 weeks'
      GROUP BY DATE_TRUNC('week', date_worked)
      ORDER BY week ASC
    `,
  ]);

  return NextResponse.json({
    weekHours: Number(weekResult._sum.totalHours ?? 0),
    monthHours: Number(monthResult._sum.totalHours ?? 0),
    totalSubmissions,
    pendingCount,
    byEmployee: byEmployee.map((e) => ({
      employeeId: e.employeeId,
      employeeName: e.employeeName,
      totalHours: Number(e._sum.totalHours ?? 0),
    })),
    byWeek: byWeek.map((w) => ({
      week: w.week,
      totalHours: w.total_hours,
    })),
  });
}
