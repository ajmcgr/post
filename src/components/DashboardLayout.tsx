import { useEffect } from "react";
import { useNavigate, Outlet, NavLink } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import { NotificationsBell } from "@/components/NotificationsBell";
import { UserMenu } from "@/components/UserMenu";
import { initNotificationsPatch } from "@/lib/notifications";
import { Loader2 } from "lucide-react";
import postLogo from "@/assets/post-logo.png";

initNotificationsPatch();


const DashboardLayout = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      navigate("/login");
    }
  }, [user, loading, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <SidebarProvider>
      <div className="min-h-screen flex flex-col w-full bg-background">
        <header className="sticky top-0 z-50 h-14 shrink-0 border-b bg-background px-3 sm:px-4">
          <div className="flex h-full min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <SidebarTrigger className="md:hidden" aria-label="Open navigation" />
              <NavLink to="/dashboard" className="flex min-w-0 items-center">
                <img src={postLogo} alt="Post" className="h-6 w-auto object-contain sm:h-7" />
              </NavLink>
            </div>
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <div className="hidden min-w-0 sm:block"><WorkspaceSwitcher /></div>
            <NotificationsBell />
            <UserMenu />
            </div>
          </div>
        </header>
        <div className="flex flex-1 min-w-0">
          <AppSidebar />
          <main className="flex-1 min-w-0">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
};

export default DashboardLayout;
