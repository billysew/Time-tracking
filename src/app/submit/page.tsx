import { auth } from "@/lib/auth";
import OvertimeForm from "./OvertimeForm";

export default async function SubmitPage() {
  const session = await auth();

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Log Overtime</h1>
        <p className="text-sm text-gray-500 mt-1">
          Submit a record for out-of-hours work.
        </p>
      </div>
      <OvertimeForm
        userEmployeeId={session?.user?.employeeId ?? null}
        isManager={
          session?.user?.role === "MANAGER" || session?.user?.role === "ADMIN"
        }
      />
    </div>
  );
}
