import { Link, useLocation } from "react-router";
import { Menu, X, User } from "lucide-react";
import { useState, useEffect } from "react";
import logoUrl from "../../assets/caterlink-logo.png";

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const location = useLocation();

  useEffect(() => {
    const existingUsers = JSON.parse(localStorage.getItem('caterlink_users') || '[]');
    if (existingUsers.length > 0) {
      setCurrentUser(existingUsers[0]);
    } else {
      setCurrentUser(null);
    }
  }, [location.pathname, location.search]);

  const getNavigation = () => {
    if (!currentUser) {
      // While signing up/logging in, hide irrelevant top-nav actions based on the selected account type.
      if (location.pathname === "/login") {
        const params = new URLSearchParams(location.search);
        const type = params.get("type");

        // Customer registration: hide "Become a Provider" + "Admin"
        if (type !== "provider") {
          return [
            { name: "Home", href: "/" },
            { name: "Find Catering", href: "/providers" },
          ];
        }

        // Provider registration: hide "Find Catering" + "Admin"
        return [
          { name: "Home", href: "/" },
        ];
      }

      return [
        { name: "Home", href: "/" },
        { name: "Find Catering", href: "/providers" },
        { name: "Become a Provider", href: "/login?type=provider" },
        { name: "Admin", href: "/admin" },
      ];
    }

    switch (currentUser.userType) {
      case 'customer':
        return [
          { name: "Home", href: "/" },
          { name: "Find Catering", href: "/providers" },
        ];
      case 'provider':
        return [
          { name: "Home", href: "/" },
          { name: "Dashboard", href: "/dashboard" },
        ];
      case 'admin':
        return [
          { name: "Home", href: "/" },
        ];
      default:
        return [
          { name: "Home", href: "/" },
          { name: "Find Catering", href: "/providers" },
          { name: "Become a Provider", href: "/login?type=provider" },
          { name: "Admin", href: "/admin" },
        ];
    }
  };

  const navigation = getNavigation();

  return (
    <header className="bg-card border-b border-border sticky top-0 z-50 shadow-sm">
      <nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-full overflow-hidden border border-border bg-card flex items-center justify-center">
                <img
                  src={logoUrl}
                  alt="CaterLink Ethiopia logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="font-bold text-xl text-foreground hidden sm:block">
                CaterLink Ethiopia
              </span>
            </Link>

            <div className="hidden md:flex gap-6">
              {navigation.map((item) => (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`px-3 py-2 rounded-lg transition-colors ${
                    location.pathname === item.href
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {item.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-4">
            <Link
              to="/login"
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border hover:bg-muted transition-colors"
            >
              <User className="w-4 h-4" />
              Login
            </Link>
            <Link
              to="/login?type=provider"
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Sign Up
            </Link>
          </div>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-lg hover:bg-muted transition-colors"
          >
            {mobileMenuOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <Menu className="w-6 h-6" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden py-4 border-t border-border">
            <div className="flex flex-col gap-2">
              {navigation.map((item) => (
                <Link
                  key={item.name}
                  to={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`px-4 py-3 rounded-lg transition-colors ${
                    location.pathname === item.href
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {item.name}
                </Link>
              ))}
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 rounded-lg border border-border hover:bg-muted transition-colors"
              >
                Login
              </Link>
              <Link
                to="/login?type=provider"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Sign Up
              </Link>
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
