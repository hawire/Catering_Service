import { useState } from "react";
import { Link, useSearchParams, useNavigate } from "react-router";
import { User, ChefHat, Mail, Lock, Eye, EyeOff, Shield, Info } from "lucide-react";
import { login, register, requestPasswordReset } from "../../services/api";
import logoUrl from "../../assets/caterlink-logo.png";

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [isLogin, setIsLogin] = useState(false); // Default to signup
  const [userType, setUserType] = useState<"customer" | "provider" | "admin">(
    searchParams.get("type") === "provider" ? "provider" : "customer"
  );
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    location: "Bahir Dar, Ethiopia",
    category: "traditional",
    startingPrice: "350",
    menuItems: "Doro Wat,Kitfo,Shiro",
    description: "Authentic Ethiopian catering with fresh traditional plates.",
    imageUrl: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [sendingReset, setSendingReset] = useState(false);

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setSendingReset(true);

    try {
      const res = await requestPasswordReset(resetEmail);
      setInfoMessage(
        res.message ||
          "If an active account exists for that email address, password reset instructions have been sent."
      );
    } catch (err: any) {
      setError(err?.message || "Unable to send password reset instructions right now.");
    } finally {
      setSendingReset(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");

    if (isLogin) {
      if (!formData.password) {
        setError("Password is required to sign in.");
        return;
      }

      try {
        const res = await login({
          email: formData.email,
          password: formData.password,
          userType,
        });

        if (res.user.userType === "provider") {
          navigate("/dashboard");
        } else if (res.user.userType === "admin") {
          navigate("/admin");
        } else {
          navigate("/providers");
        }
      } catch (err: any) {
        console.error('Failed to login:', err);
        setError(err.message || "Invalid email or password.");
      }
    } else {
      if (userType === 'admin') {
        setError("Administrator accounts cannot be publicly registered. Please sign in with your administrator credentials.");
        return;
      }

      if (!formData.password || formData.password.length < 8) {
        setError("Password must be at least 8 characters long.");
        return;
      }

      try {
        const res = await register({
          name: formData.name,
          email: formData.email,
          password: formData.password,
          phone: formData.phone,
          location: formData.location,
          category: userType === 'provider' ? formData.category : undefined,
          startingPricePerPerson: userType === 'provider' ? Number(formData.startingPrice) : undefined,
          menuItems: userType === 'provider' ? formData.menuItems.split(',').map((item) => item.trim()).filter(Boolean) : undefined,
          imageUrl: formData.imageUrl || undefined,
          description: userType === 'provider' ? formData.description : undefined,
          userType,
        });

        if (res.user.userType === "provider") {
          navigate("/dashboard");
        } else {
          navigate("/providers");
        }
      } catch (err: any) {
        console.error('Failed to sign up:', err);
        setError(err.message || "Could not create account at this time.");
      }
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-gradient-to-br from-[#c8502e]/10 via-background to-[#2d7a4e]/10">
      <div className="w-full max-w-md">
        <div className="bg-card rounded-2xl shadow-xl p-8 border border-border">
          <div className="text-center mb-8">
            <div className="w-16 h-16 rounded-full overflow-hidden border border-border bg-white flex items-center justify-center mx-auto mb-4">
              <img
                src={logoUrl}
                alt="CaterLink Ethiopia logo"
                className="w-full h-full object-contain"
              />
            </div>
            <h2 className="text-3xl font-bold mb-2">
              {isForgotPassword
                ? "Reset Password"
                : isLogin
                  ? "Welcome Back"
                  : "Join CaterLink"}
            </h2>
            <p className="text-muted-foreground">
              {isForgotPassword
                ? "We will send a single-use reset link to your registered email"
                : isLogin
                  ? "Sign in to your existing account"
                  : "Create your account to get started"}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 mb-6">
            <button
              type="button"
              onClick={() => {
                setUserType("customer");
                setIsForgotPassword(false);
                setError("");
                setInfoMessage("");
              }}
              className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                userType === "customer"
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50"
              }`}
            >
              <User className={`w-6 h-6 ${userType === "customer" ? "text-primary" : "text-muted-foreground"}`} />
              <span className={`font-medium ${userType === "customer" ? "text-primary" : "text-muted-foreground"}`}>
                Customer
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setUserType("provider");
                setIsForgotPassword(false);
                setError("");
                setInfoMessage("");
              }}
              className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                userType === "provider"
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50"
              }`}
            >
              <ChefHat className={`w-6 h-6 ${userType === "provider" ? "text-primary" : "text-muted-foreground"}`} />
              <span className={`font-medium ${userType === "provider" ? "text-primary" : "text-muted-foreground"}`}>
                Provider
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setUserType("admin");
                setIsLogin(true); // Admins can only sign in
                setIsForgotPassword(false);
                setError("");
                setInfoMessage("");
              }}
              className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                userType === "admin"
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50"
              }`}
            >
              <Shield className={`w-6 h-6 ${userType === "admin" ? "text-primary" : "text-muted-foreground"}`} />
              <span className={`font-medium ${userType === "admin" ? "text-primary" : "text-muted-foreground"}`}>
                Admin
              </span>
            </button>
          </div>

          {isForgotPassword ? (
            <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
              {error && (
                <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
                  <p className="text-sm text-destructive">{error}</p>
                </div>
              )}

              {infoMessage && (
                <div className="bg-primary/10 border border-primary/20 rounded-lg p-4 flex items-center gap-2">
                  <Info className="w-4 h-4 text-primary shrink-0" />
                  <p className="text-sm text-primary">{infoMessage}</p>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium mb-2">Registered Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="your@email.com"
                    className="w-full pl-10 pr-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={sendingReset}
                className="w-full py-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors font-medium shadow-md"
              >
                {sendingReset ? "Sending Reset Link..." : "Send Reset Link"}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setIsForgotPassword(false);
                    setError("");
                    setInfoMessage("");
                  }}
                  className="text-sm text-primary hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          ) : !isLogin && userType === 'admin' ? (
            <div className="bg-muted p-6 rounded-xl border border-border text-center space-y-4">
              <Shield className="w-10 h-10 text-primary mx-auto" />
              <h3 className="font-bold text-lg">Administrator Access</h3>
              <p className="text-sm text-muted-foreground">
                Administrator accounts cannot be self-registered. If you have been granted administrative privileges, please sign in.
              </p>
              <button
                type="button"
                onClick={() => setIsLogin(true)}
                className="w-full py-3 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
              >
                Sign In as Administrator
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
                  <p className="text-sm text-destructive">{error}</p>
                </div>
              )}

              {infoMessage && (
                <div className="bg-primary/10 border border-primary/20 rounded-lg p-4 flex items-center gap-2">
                  <Info className="w-4 h-4 text-primary shrink-0" />
                  <p className="text-sm text-primary">{infoMessage}</p>
                </div>
              )}

              {!isLogin && (
                <div>
                  <label className="block text-sm font-medium mb-2">
                    {userType === "provider" ? "Business Name" : "Full Name"}
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder={userType === "provider" ? "Mama Almaz Kitchen" : "Abebe Kebede"}
                    className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    required={!isLogin}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium mb-2">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="your@email.com"
                    className="w-full pl-10 pr-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
              </div>

              {!isLogin && (
                <div>
                  <label className="block text-sm font-medium mb-2">Phone Number</label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+251 911 123 456"
                    className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    required={!isLogin}
                  />
                </div>
              )}

              {!isLogin && userType === 'provider' && (
                <>
                  <div>
                    <label className="block text-sm font-medium mb-2">Business Location</label>
                    <input
                      type="text"
                      value={formData.location}
                      onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                      placeholder="Bahir Dar, Ethiopia"
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Catering Category</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="traditional">Traditional</option>
                      <option value="wedding">Wedding</option>
                      <option value="holiday">Holiday</option>
                      <option value="corporate">Corporate</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Starting Price Per Person (Birr)</label>
                    <input
                      type="number"
                      value={formData.startingPrice}
                      onChange={(e) => setFormData({ ...formData, startingPrice: e.target.value })}
                      placeholder="350"
                      min="50"
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Food Items / Menu (comma-separated)</label>
                    <textarea
                      value={formData.menuItems}
                      onChange={(e) => setFormData({ ...formData, menuItems: e.target.value })}
                      placeholder="Doro Wat, Kitfo, Shiro"
                      rows={3}
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Provider Description</label>
                    <textarea
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder="Describe your catering specialty and experience."
                      rows={3}
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-2">Image URL (Optional)</label>
                    <input
                      type="url"
                      value={formData.imageUrl}
                      onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
                      placeholder="https://images.unsplash.com/..."
                      className="w-full px-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-sm font-medium mb-2">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    placeholder={isLogin ? "Enter your password" : "At least 8 characters"}
                    minLength={8}
                    className="w-full pl-10 pr-12 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {isLogin && (
                <div className="text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(formData.email);
                      setIsForgotPassword(true);
                      setError("");
                      setInfoMessage("");
                    }}
                    className="text-sm text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors font-medium shadow-md"
              >
                {isLogin ? "Sign In" : "Create Account"}
              </button>
            </form>
          )}

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => {
                setIsLogin(!isLogin);
                setIsForgotPassword(false);
                setError("");
                setInfoMessage("");
              }}
              className="text-sm text-muted-foreground hover:text-primary"
            >
              {isLogin ? (
                <>
                  Don't have an account?{" "}
                  <span className="font-medium text-primary">Sign up</span>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <span className="font-medium text-primary">Sign in</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-6 pt-6 border-t border-border text-center">
            <Link to="/" className="text-sm text-muted-foreground hover:text-primary">
              ← Back to home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
