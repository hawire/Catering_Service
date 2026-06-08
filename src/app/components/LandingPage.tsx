import { Link } from "react-router";
import { Search, UtensilsCrossed, Calendar, Users, Star, MapPin, ChevronRight } from "lucide-react";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import { fetchAllProviders, Provider } from "../../data/providers";
import React, { useState, useEffect } from "react";
import logoUrl from "../../assets/caterlink-logo.png";

export function LandingPage() {
  const [providersList, setProvidersList] = useState<Provider[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    fetchAllProviders().then(setProvidersList).catch((error) => {
      console.error('Failed to load providers from backend:', error);
    });
  }, []);

  const categories = [
    {
      value: "wedding",
      name: "Wedding Catering",
      description: "Traditional Ethiopian wedding feasts",
      icon: Users,
      image: "https://images.unsplash.com/photo-1691826280486-2a7f9a40441c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=600",
    },
    {
      value: "holiday",
      name: "Holiday Meals",
      description: "Celebrate Ethiopian holidays authentically",
      icon: Calendar,
      image: "https://images.unsplash.com/photo-1765338915553-6e02fe63ff4f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=600",
    },
    {
      value: "corporate",
      name: "Corporate Events",
      description: "Impress your clients with Ethiopian cuisine",
      icon: UtensilsCrossed,
      image: "https://images.unsplash.com/photo-1640116345144-8fca02e277b8?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=600",
    },
    {
      value: "traditional",
      name: "Traditional Dishes",
      description: "Authentic injera, doro wat, tibs & more",
      icon: UtensilsCrossed,
      image: "https://images.unsplash.com/photo-1630861413071-a424a4d6d155?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=600",
    },
  ];

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredProviders = normalizedSearch.length
    ? providersList.filter((provider) => {
        const matchesName = provider.name.toLowerCase().includes(normalizedSearch);
        const matchesSpecialty = provider.specialties.some((s) => s.toLowerCase().includes(normalizedSearch));
        return matchesName || matchesSpecialty;
      })
    : providersList;

  const featuredProviders = filteredProviders.slice(0, 3);

  return (
    <div className="min-h-screen">
      <section className="relative bg-gradient-to-br from-[#c8502e]/10 via-background to-[#2d7a4e]/10 overflow-hidden">
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-10 left-10 w-32 h-32 rounded-full bg-[#c8502e]" />
          <div className="absolute bottom-20 right-20 w-48 h-48 rounded-full bg-[#2d7a4e]" />
          <div className="absolute top-1/2 left-1/2 w-64 h-64 rounded-full bg-[#d4a574]" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 md:py-24">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-foreground mb-6 leading-tight">
                Authentic Ethiopian Catering at Your Fingertips
              </h1>
              <p className="text-lg md:text-xl text-muted-foreground mb-8">
                Connect with trusted Ethiopian catering providers for weddings,
                holidays, corporate events, and special occasions.
              </p>

              <div className="bg-card rounded-2xl shadow-lg p-6 mb-8">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="flex-1 relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Find Ethiopian catering near you..."
                      className="w-full pl-12 pr-4 py-3 rounded-lg border border-border bg-input-background focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <Link
                    to={normalizedSearch.length ? `/providers?search=${encodeURIComponent(normalizedSearch)}` : "/providers"}
                    className="px-6 py-3 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
                  >
                    Search
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Star className="w-5 h-5 text-[#d4a574] fill-[#d4a574]" />
                  <span>Verified atering Providers </span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Users className="w-5 h-5 text-[#2d7a4e]" />
                  <span> Happy Customers</span>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="aspect-square rounded-3xl overflow-hidden shadow-2xl">
                <ImageWithFallback
                  src="https://images.unsplash.com/photo-1765338915553-6e02fe63ff4f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1200"
                  alt="Ethiopian food platter with injera and stews"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="absolute -bottom-6 -right-6 bg-card rounded-2xl shadow-xl p-6 border border-border max-w-xs">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#c8502e] to-[#2d7a4e]" />
                  <div>
                    <p className="font-semibold">Traditional Coffee Ceremony</p>
                    <p className="text-sm text-muted-foreground">Included with every booking</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="py-16 md:py-24 bg-muted/30">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">How It Works</h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Find the perfect Bahir Dar catering provider in three simple steps.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-card rounded-3xl p-8 shadow-sm">
              <div className="text-primary text-4xl font-bold mb-4">1</div>
              <h3 className="text-xl font-semibold mb-3">Browse Providers</h3>
              <p className="text-muted-foreground">
                Search trusted Bahir Dar caterers and view menus, ratings, and reviews.
              </p>
            </div>
            <div className="bg-card rounded-3xl p-8 shadow-sm">
              <div className="text-primary text-4xl font-bold mb-4">2</div>
              <h3 className="text-xl font-semibold mb-3">View Details</h3>
              <p className="text-muted-foreground">
                Open a provider profile to compare prices and available packages.
              </p>
            </div>
            <div className="bg-card rounded-3xl p-8 shadow-sm">
              <div className="text-primary text-4xl font-bold mb-4">3</div>
              <h3 className="text-xl font-semibold mb-3">Book with Confidence</h3>
              <p className="text-muted-foreground">
                Book your event directly and let the provider handle the rest.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="about-us" className="py-16 md:py-24 bg-background">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold mb-4">About Us</h2>
              <p className="text-lg text-muted-foreground mb-6">
                CaterLink Ethiopia connects local Bahir Dar catering providers with customers looking for authentic and reliable Ethiopian food for weddings, holidays, corporate events, and celebrations.
              </p>
              <p className="text-lg text-muted-foreground">
                Our mission is to make it easy to discover top-rated caterers, compare real provider details, and book the perfect team for your event in Bahir Dar.
              </p>
            </div>
            <div className="rounded-3xl overflow-hidden shadow-xl bg-white">
              <img
                src={logoUrl}
                alt="CaterLink Ethiopia"
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 md:py-24 bg-background">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">Browse by Category</h2>
            <p className="text-lg text-muted-foreground">
              Find the perfect catering for your occasion
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {categories.map((category) => (
              <Link
                key={category.name}
                to={`/providers?category=${encodeURIComponent(category.value)}`}
                className="group relative overflow-hidden rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300"
              >
                <div className="aspect-[4/3] relative">
                  <ImageWithFallback
                    src={category.image}
                    alt={category.name}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />
                </div>
                <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                  <category.icon className="w-8 h-8 mb-3" />
                  <h3 className="text-xl font-bold mb-1">{category.name}</h3>
                  <p className="text-sm text-white/80">{category.description}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 md:py-24 bg-muted/30">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">Featured Catering Providers</h2>
            <p className="text-lg text-muted-foreground">
              Top-rated caterers trusted by thousands
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {featuredProviders.map((provider) => (
              <Link
                key={provider.id}
                to={`/providers/${provider.id}`}
                className="bg-card rounded-2xl shadow-lg overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1"
              >
                <div className="aspect-[4/3] relative">
                  <ImageWithFallback
                    src={provider.image}
                    alt={provider.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <h3 className="font-bold text-xl mb-1">{provider.name}</h3>
                      <div className="flex items-center gap-1 text-muted-foreground text-sm">
                        <MapPin className="w-4 h-4" />
                        {provider.location}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 bg-[#d4a574]/20 px-2 py-1 rounded-lg">
                      <Star className="w-4 h-4 text-[#d4a574] fill-[#d4a574]" />
                      <span className="font-semibold">{provider.rating}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 mb-4">
                    {provider.specialties.map((specialty) => (
                      <span
                        key={specialty}
                        className="px-3 py-1 bg-primary/10 text-primary text-sm rounded-full"
                      >
                        {specialty}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t border-border">
                    <div>
                      <p className="text-sm text-muted-foreground">Starting from</p>
                      <p className="font-bold text-lg text-primary">{provider.price}</p>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {provider.reviews} reviews
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <div className="text-center mt-12">
            <Link
              to="/providers"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              View All Providers
              <ChevronRight className="w-5 h-5" />
            </Link>
          </div>
        </div>
      </section>

      <section className="py-16 md:py-24 bg-gradient-to-br from-[#c8502e] to-[#2d7a4e] text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto">
            <h2 className="text-3xl md:text-4xl font-bold mb-6">
              Are You an Ethiopian Catering Provider?
            </h2>
            <p className="text-lg mb-8 text-white/90">
              Join CaterLink Ethiopia and connect with customers looking for
              authentic Ethiopian cuisine. Grow your business with our trusted
              platform.
            </p>
            <Link
              to="/login?type=provider"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-lg bg-white text-[#c8502e] hover:bg-white/90 transition-colors"
            >
              Start Earning Today
              <ChevronRight className="w-5 h-5" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
