import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import AdminUsers from "@/components/admin/AdminUsers";

export default function AdminUsersPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="sticky top-0 z-20 bg-slate-950/85 backdrop-blur border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/admin" className="p-2 -ml-2 hover:bg-white/5 rounded-md">
            <ArrowLeft className="h-4 w-4 text-white/60" />
          </Link>
          <h1 className="font-display text-lg font-bold">All Users</h1>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-4 py-6">
        <AdminUsers />
      </main>
    </div>
  );
}
