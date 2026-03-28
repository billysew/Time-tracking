import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const employees = await prisma.employee.findMany({
    where: { isActive: true },
    select: { id: true, name: true, team: true, department: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json(employees);
}
