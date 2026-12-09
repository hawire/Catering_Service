import { Link, useLocation, useNavigate } from "react-router";
import { Menu, X, User, LogOut, Shield, ChefHat } from "lucide-react";
import { useState, useEffect } from "react";
import { logout } from "../../services/api";
import logoUrl from "../../assets/caterlink-logo.png";

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const existingUsers = JSON.parse(localStorage.getItem('caterlink_users') || '[]');
    if (existingUsers.length > 0) {
      setCurrentUser(existingUsers[0]);
    } else {
      setCurrentUser(null);
    }
  }, [location.pathname, location.search]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setCurrentUser(null);
      setMobileMenuOpen(false);
      navigate("/login");
    }
  };

  const getNavigation = () => {
    if (!currentUser) {
      // While signing up/logging in, hide irrelevant top-nav actions based on the selected account type.
      if (location.pathname === "/login") {
        const params = new URLSearchParams(location.search);
        const type = params.get("type");

        if (type === "provider") {
          return [
            { name: "Home", href: "/" },
          ];
        }

        return [
          { name: "Home", href: "/" },
          { name: "Find Catering", href: "/providers" },
        ];
      }

      return [
        { name: "Home", href: "/" },
        { name: "Find Catering", href: "/providers" },
        { name: "Become a Provider", href: "/login?type=provider" },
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
          { name: "Find Catering", href: "/providers" },
          { name: "Dashboard", href: "/dashboard" },
        ];
      case 'admin':
        return [
          { name: "Home", href: "/" },
          { name: "Find Catering", href: "/providers" },
          { name: "Admin Panel", href: "/admin" },
        ];
      default:
        return [
          { name: "Home", href: "/" },
          { name: "Find Catering", href: "/providers" },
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
                      ? "bg-primary/10 text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {item.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-4">
            {currentUser ? (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-muted text-sm">
                  {currentUser.userType === 'admin' ? (
                    <Shield className="w-4 h-4 text-primary" />
                  ) : currentUser.userType === 'provider' ? (
                    <ChefHat className="w-4 h-4 text-[#2d7a4e]" />
                  ) : (
                    <User className="w-4 h-4 text-muted-foreground" />
                  )}
                  <span className="font-medium text-foreground max-w-[140px] truncate">
                    {currentUser.name || currentUser.email}
                  </span>
                  <span className="text-xs uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                    {currentUser.userType}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors text-sm"
                  title="Sign out of CaterLink"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            ) : (
              <>
                <Link
                  to="/login"
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border hover:bg-muted transition-colors text-sm font-medium"
                >
                  <User className="w-4 h-4" />
                  Login
                </Link>
                <Link
                  to="/login?type=customer"
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm font-medium shadow-sm"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-lg hover:bg-muted transition-colors"
            aria-label="Toggle navigation menu"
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
              {currentUser && (
                <div className="px-4 py-2 mb-2 rounded-lg bg-muted text-sm flex items-center justify-between">
                  <div>
                    <p className="font-semibold">{currentUser.name || currentUser.email}</p>
                    <p className="text-xs text-muted-foreground capitalize">{currentUser.userType}</p>
                  </div>
                  <button
                    onClick={handleLogout}
                    className="flex items-center gap-1 text-xs text-destructive hover:underline"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}

              {navigation.map((item) => (
                <Link
                  key={item.name}
                  to={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`px-4 py-3 rounded-lg transition-colors ${
                    location.pathname === item.href
                      ? "bg-primary/10 text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {item.name}
                </Link>
              ))}

              {!currentUser && (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="px-4 py-3 rounded-lg border border-border hover:bg-muted transition-colors text-center"
                  >
                    Login
                  </Link>
                  <Link
                    to="/login?type=customer"
                    onClick={() => setMobileMenuOpen(false)}
                    className="px-4 py-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-center"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
