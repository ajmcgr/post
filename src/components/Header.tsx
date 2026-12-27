import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import postLogo from "@/assets/post-logo.png";

interface HeaderProps {
  showSignup?: boolean;
}

const Header = ({ showSignup = false }: HeaderProps) => {
  const { user } = useAuth();

  return (
    <header className="bg-card">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
        <a href="https://trypost.ai" className="flex items-center gap-2 shrink-0">
          <img src={postLogo} alt="Post" className="h-[27.6px] sm:h-[36.8px] lg:h-[34px]" />
        </a>
        <nav className="hidden sm:flex flex-1 justify-center items-center gap-4 md:gap-8">
          <Link to="/pricing" className="text-xs sm:text-sm font-medium text-foreground hover:opacity-80 transition-colors">
            Pricing
          </Link>
          <Link to="/faq" className="text-xs sm:text-sm font-medium text-foreground hover:opacity-80 transition-colors">
            FAQ
          </Link>
          <Link to="/resources" className="text-xs sm:text-sm font-medium text-foreground hover:opacity-80 transition-colors">
            Resources
          </Link>
        </nav>
        {user ? (
          <Link to="/dashboard">
            <Button>Go to Dashboard →</Button>
          </Link>
        ) : (
          showSignup && (
            <div className="flex items-center gap-1 sm:gap-4">
              <Link to="/login">
                <Button variant="ghost" className="h-9 px-2 text-xs bg-transparent hover:bg-transparent text-foreground hover:text-foreground sm:h-10 sm:px-4 sm:text-sm">Login</Button>
              </Link>
              <Link to="/signup">
                <Button size="lg" className="h-9 px-3 text-xs sm:h-12 sm:px-6 sm:text-sm">Sign Up →</Button>
              </Link>
            </div>
          )
        )}
      </div>
    </header>
  );
};

export default Header;
