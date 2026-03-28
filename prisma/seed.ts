import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import "dotenv/config";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const EMPLOYEES = [
  { name: "Alice Johnson", email: "alice.johnson@company.com", team: "Engineering", department: "Technology" },
  { name: "Bob Smith", email: "bob.smith@company.com", team: "Engineering", department: "Technology" },
  { name: "Carol White", email: "carol.white@company.com", team: "Engineering", department: "Technology" },
  { name: "David Brown", email: "david.brown@company.com", team: "QA", department: "Technology" },
  { name: "Emma Davis", email: "emma.davis@company.com", team: "QA", department: "Technology" },
  { name: "Frank Miller", email: "frank.miller@company.com", team: "DevOps", department: "Technology" },
  { name: "Grace Wilson", email: "grace.wilson@company.com", team: "Product", department: "Product" },
  { name: "Henry Moore", email: "henry.moore@company.com", team: "Design", department: "Product" },
  { name: "Isabella Taylor", email: "isabella.taylor@company.com", team: "Marketing", department: "Commercial" },
  { name: "Jack Anderson", email: "jack.anderson@company.com", team: "Sales", department: "Commercial" },
  { name: "Karen Thomas", email: "karen.thomas@company.com", team: "Finance", department: "Operations" },
  { name: "Liam Jackson", email: "liam.jackson@company.com", team: "HR", department: "Operations" },
];

async function main() {
  console.log("Seeding database...");

  // Create employees
  const createdEmployees: { id: string; email: string }[] = [];
  for (const emp of EMPLOYEES) {
    const employee = await prisma.employee.upsert({
      where: { email: emp.email },
      update: {},
      create: emp,
    });
    createdEmployees.push({ id: employee.id, email: employee.email });
    console.log(`  Employee: ${emp.name}`);
  }

  // Create manager user (no employee link)
  const managerHash = await bcrypt.hash("manager123", 12);
  const manager = await prisma.user.upsert({
    where: { email: "manager@company.com" },
    update: {},
    create: {
      email: "manager@company.com",
      passwordHash: managerHash,
      role: "MANAGER",
    },
  });
  console.log(`  Manager user: manager@company.com`);

  // Create admin user
  const adminHash = await bcrypt.hash("admin123", 12);
  await prisma.user.upsert({
    where: { email: "admin@company.com" },
    update: {},
    create: {
      email: "admin@company.com",
      passwordHash: adminHash,
      role: "ADMIN",
    },
  });
  console.log(`  Admin user: admin@company.com`);

  // Create employee users (first 4)
  const employeePassword = await bcrypt.hash("employee123", 12);
  for (const { id, email } of createdEmployees.slice(0, 4)) {
    await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        email,
        passwordHash: employeePassword,
        role: "EMPLOYEE",
        employeeId: id,
      },
    });
    console.log(`  Employee user: ${email}`);
  }

  // Create sample overtime entries
  const [alice, bob, carol, david] = createdEmployees;

  const sampleEntries = [
    {
      employeeId: alice.id,
      employeeName: "Alice Johnson",
      dateWorked: new Date("2026-03-20"),
      startTime: "18:00",
      endTime: "21:00",
      totalHours: 3,
      reason: "Production incident response — database outage required emergency patch deployment and post-incident analysis.",
      jiraTicket: "OPS-1042",
      status: "APPROVED" as const,
      reviewedById: manager.id,
      reviewedAt: new Date("2026-03-21"),
      managerComment: "Approved. Critical incident, well handled.",
    },
    {
      employeeId: bob.id,
      employeeName: "Bob Smith",
      dateWorked: new Date("2026-03-22"),
      startTime: "17:30",
      endTime: "20:30",
      totalHours: 3,
      reason: "Sprint deadline — completed remaining API endpoints for the Q1 feature release that was blocked by dependency issues.",
      jiraTicket: "PROJ-2210",
      status: "REVIEWED" as const,
      reviewedById: manager.id,
      reviewedAt: new Date("2026-03-23"),
    },
    {
      employeeId: carol.id,
      employeeName: "Carol White",
      dateWorked: new Date("2026-03-24"),
      startTime: "18:00",
      endTime: "20:00",
      totalHours: 2,
      reason: "Client demo preparation — built and tested live demo environment for the prospect meeting on Monday morning.",
      jiraTicket: "SALES-88",
      status: "PENDING" as const,
    },
    {
      employeeId: alice.id,
      employeeName: "Alice Johnson",
      dateWorked: new Date("2026-03-25"),
      startTime: "19:00",
      endTime: "22:00",
      totalHours: 3,
      reason: "Security patch deployment — applied critical CVE fixes to production environment during low-traffic window.",
      jiraTicket: "SEC-204",
      status: "PENDING" as const,
    },
    {
      employeeId: david.id,
      employeeName: "David Brown",
      dateWorked: new Date("2026-03-18"),
      startTime: "17:00",
      endTime: "19:30",
      totalHours: 2.5,
      reason: "Regression testing for v3.2 release. Extended test run required due to discovered edge cases in payment flow.",
      jiraTicket: "QA-330",
      status: "APPROVED" as const,
      reviewedById: manager.id,
      reviewedAt: new Date("2026-03-19"),
    },
    {
      employeeId: bob.id,
      employeeName: "Bob Smith",
      dateWorked: new Date("2026-03-15"),
      startTime: "10:00",
      endTime: "14:00",
      totalHours: 4,
      reason: "Saturday sprint kickoff and architecture planning session for new microservices migration project.",
      jiraTicket: "ARCH-55",
      status: "APPROVED" as const,
      reviewedById: manager.id,
      reviewedAt: new Date("2026-03-17"),
      managerComment: "Good effort on the architecture planning.",
    },
    {
      employeeId: carol.id,
      employeeName: "Carol White",
      dateWorked: new Date("2026-03-10"),
      startTime: "18:00",
      endTime: "21:30",
      totalHours: 3.5,
      reason: "Hotfix deployment for mobile app crash affecting 15% of iOS users. Root cause: nil pointer exception in session handler.",
      jiraTicket: "MOB-189",
      status: "APPROVED" as const,
      reviewedById: manager.id,
      reviewedAt: new Date("2026-03-11"),
    },
  ];

  for (const entry of sampleEntries) {
    await prisma.overtimeEntry.create({ data: entry });
  }

  console.log(`  Created ${sampleEntries.length} sample overtime entries`);
  console.log("\nSeed complete!");
  console.log("\nDemo credentials:");
  console.log("  Manager:  manager@company.com / manager123");
  console.log("  Admin:    admin@company.com / admin123");
  console.log("  Employee: alice.johnson@company.com / employee123");
  console.log("  Employee: bob.smith@company.com / employee123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
