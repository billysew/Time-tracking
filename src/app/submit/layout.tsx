import NavBar from "@/components/NavBar";

export default function SubmitLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />
      <main className="flex-1 py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
