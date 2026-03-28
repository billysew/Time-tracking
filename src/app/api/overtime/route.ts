import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { overtimeSchema } from "@/lib/validations";
import { calculateHours } from "@/lib/utils";
import { Prisma } from "@prisma/client";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const isManager =
    session.user.role === "MANAGER" || session.user.role === "ADMIN";
  const { searchParams } = new URL(request.url);

  const page = parseInt(searchParams.get("page") ?? "1");
  const limit = parseInt(searchParams.get("limit") ?? "50");
  const skip = (page - 1) * limit;

  const where: Prisma.OvertimeEntryWhereInput = {};

  // Employees can only see their own entries
  if (!isManager) {
    if (!session.user.employeeId) {
      return NextResponse.json({ entries: [], total: 0 });
    }
    where.employeeId = session.user.employeeId;
  }

  // Manager filters
  if (isManager) {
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
      if (dateFrom) where.dateWorked.gte = new Date(dateFrom);
      if (dateTo) where.dateWorked.lte = new Date(dateTo);
    }
    if (team) {
      where.employee = { team };
    }
  }

  const [entries, total] = await Promise.all([
    prisma.overtimeEntry.findMany({
      where,
      include: {
        employee: { select: { team: true, department: true } },
        reviewedBy: { select: { email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.overtimeEntry.count({ where }),
  ]);

  return NextResponse.json({ entries, total, page, limit });
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = overtimeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten().fieldErrors },
      { status: 422 }
    );
  }

  const data = parsed.data;

  // Verify the employee exists and, for non-managers, matches the session user
  const employee = await prisma.employee.findUnique({
    where: { id: data.employeeId },
  });

  if (!employee) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  const isManager =
    session.user.role === "MANAGER" || session.user.role === "ADMIN";

  if (!isManager && session.user.employeeId !== data.employeeId) {
    return NextResponse.json(
      { error: "You can only submit overtime for yourself" },
      { status: 403 }
    );
  }

  // Calculate total hours
  let totalHours = data.totalHours ?? 0;
  if (data.startTime && data.endTime) {
    totalHours = calculateHours(data.startTime, data.endTime);
  }

  const entry = await prisma.overtimeEntry.create({
    data: {
      employeeId: data.employeeId,
      employeeName: employee.name,
      dateWorked: new Date(data.dateWorked),
      startTime: data.startTime ?? null,
      endTime: data.endTime ?? null,
      totalHours,
      reason: data.reason.trim(),
      jiraTicket: data.jiraTicket.toUpperCase(),
      status: "PENDING",
    },
  });

  return NextResponse.json(entry, { status: 201 });
}
