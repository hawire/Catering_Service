import { Link } from "react-router";
import { Mail, Phone } from "lucide-react";
import logoUrl from "../../assets/caterlink-logo.png";

export function Footer() {
  return (
    <footer className="bg-card border-t border-border mt-auto">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="col-span-1 md:col-span-2">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-10 h-10 rounded-full overflow-hidden border border-border bg-white flex items-center justify-center">
                <img
                  src={logoUrl}
                  alt="CaterLink Ethiopia logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="font-bold text-xl">CaterLink Ethiopia</span>
            </div>
            <p className="text-muted-foreground mb-4 max-w-md">
              Connecting authentic Ethiopian catering providers with customers
              across Ethiopia. Bringing traditional flavors to your events.
            </p>
          </div>

          <div>
            <h3 className="font-semibold mb-4">Quick Links</h3>
            <ul className="space-y-2">
              <li>
                <Link
                  to="/providers"
                  className="text-muted-foreground hover:text-primary transition-colors"
                >
                  Find Catering
                </Link>
              </li>
              <li>
                <Link
                  to="/login?type=provider"
                  className="text-muted-foreground hover:text-primary transition-colors"
                >
                  Become a Provider
                </Link>
              </li>
              <li>
                <a
                  href="/#how-it-works"
                  className="text-muted-foreground hover:text-primary transition-colors"
                >
                  How It Works
                </a>
              </li>
              <li>
                <a
                  href="/#about-us"
                  className="text-muted-foreground hover:text-primary transition-colors"
                >
                  About Us
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4">Contact</h3>
            <ul className="space-y-3">
              <li className="flex items-center gap-2 text-muted-foreground">
                <Mail className="w-4 h-4" />
                <span>info@caterlink.et</span>
              </li>
              <li className="flex items-center gap-2 text-muted-foreground">
                <Phone className="w-4 h-4" />
                <span>+251 911 123 456</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 pt-8 border-t border-border text-center text-muted-foreground">
          <p>&copy; 2026 CaterLink Ethiopia. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
