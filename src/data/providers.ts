import { database } from "../database/database";
import { getProviders } from "../services/api";
import tibsImg from "../assets/dishes/tibs.jpg";
import doroWatImg from "../assets/dishes/doro-wat.jpg";
import kitfoImg from "../assets/dishes/kitfo.jpg";
import shiroImg from "../assets/dishes/shiro.jpg";
import beyaynetuImg from "../assets/dishes/beyaynetu.jpg";
import firfirImg from "../assets/dishes/firfir.jpg";
import gomenImg from "../assets/dishes/gomen.jpg";
import misirWatImg from "../assets/dishes/misir-wat.jpg";
import coffeeCeremonyImg from "../assets/dishes/coffee-ceremony.jpg";
import ethiopianFeastImg from "../assets/dishes/ethiopian-feast.jpg";

export const COMMISSION_PERCENTAGE = 3;

export interface ProviderMenuItem {
  name: string;
  description: string;
  price: string;
  image: string;
}

export interface Provider {
  id: number;
  name: string;
  location: string;
  rating: number;
  reviews: number;
  specialties: string[];
  price: string;
  pricePerPerson: number;
  image: string;
  category: string;
  phone: string;
  email: string;
  coverImage: string;
  description: string;
  menuItems?: ProviderMenuItem[];
  isRegistered?: boolean;
}

export const FOOD_IMAGES = {
  doro: doroWatImg,
  kitfo: kitfoImg,
  tibs: tibsImg,
  shiro: shiroImg,
  beyaynetu: beyaynetuImg,
  firfir: firfirImg,
  gomen: gomenImg,
  misir: misirWatImg,
  coffee: coffeeCeremonyImg,
  default: ethiopianFeastImg,
} as const;

export type FoodImageKey = keyof typeof FOOD_IMAGES;

const DISH_KEYWORD_RULES: Array<{ key: Exclude<FoodImageKey, "default">; terms: string[] }> = [
  { key: "doro", terms: ["doro wat", "doro", "chicken stew", "ዶሮ ወጥ", "ዶሮ"] },
  { key: "kitfo", terms: ["kitfo", "ክትፎ"] },
  { key: "tibs", terms: ["tibs", "shekla", "zilzil", "ጥብስ", "ዝልዝል"] },
  { key: "shiro", terms: ["shiro", "tegamino", "ሽሮ ወጥ", "ሽሮ"] },
  {
    key: "beyaynetu",
    terms: ["beyaynetu", "bayaynetu", "fasting", "vegetarian", "vegan", "በያይነቱ", "የጾም"],
  },
  { key: "firfir", terms: ["firfir", "fitfit", "quanta", "ፍርፍር", "ቋንጣ"] },
  { key: "gomen", terms: ["gomen", "collard", "ጎመን"] },
  { key: "misir", terms: ["misir wat", "misir", "mesir", "lentil", "ምስር ወጥ", "ምስር"] },
  { key: "coffee", terms: ["coffee", "buna", "jebena", "ቡና", "ጀበና"] },
];

export const resolveFoodImageKey = (dish: string): FoodImageKey => {
  const normalized = String(dish || "").trim().toLowerCase();
  if (!normalized) return "default";

  for (const rule of DISH_KEYWORD_RULES) {
    if (rule.terms.some((term) => normalized.includes(term))) {
      return rule.key;
    }
  }

  return "default";
};

export const getFoodImageForDish = (dish: string): string => {
  return FOOD_IMAGES[resolveFoodImageKey(dish)];
};

const buildMenuItems = (menuItems?: string[], category?: string, startingPrice?: number) => {
  if (!menuItems || menuItems.length === 0) {
    return [
      {
        name: `${category ? category.charAt(0).toUpperCase() + category.slice(1) : "Traditional"} Feast`,
        description: `A popular ${category || "Ethiopian"} catering package with seasonal favorites.`,
        price: `${startingPrice ?? 350} Birr/platter`,
        image: getFoodImageForDish(category || "default"),
      },
    ];
  }

  return menuItems.map((name, index) => ({
    name,
    description: `Fresh ${name} prepared in authentic Ethiopian style.`,
    price: `${Math.max(150, (startingPrice ?? 350) + (index * 50))} Birr/platter`,
    image: getFoodImageForDish(name),
  }));
};

export const providers: Provider[] = [
  {
    id: 1,
    name: "Mama Almaz Kitchen",
    location: "Bahir Dar, Tana Plaza",
    rating: 4.9,
    reviews: 156,
    specialties: ["Doro Wat", "Injera", "Kitfo"],
    price: "350 Birr/person",
    pricePerPerson: 350,
    image: FOOD_IMAGES.doro,
    category: "wedding",
    phone: "+251 911 234 567",
    email: "almaz@caterlink.et",
    coverImage: FOOD_IMAGES.default,
    description: "Family-owned Bahir Dar catering service with over 15 years of experience offering authentic Ethiopian cuisine.",
    menuItems: [
      {
        name: "Doro Wat",
        description: "Traditional spicy chicken stew with hard-boiled eggs.",
        price: "450 Birr/platter",
        image: FOOD_IMAGES.doro,
      },
      {
        name: "Kitfo",
        description: "Minced raw beef with mitmita and Ethiopian butter.",
        price: "550 Birr/platter",
        image: FOOD_IMAGES.kitfo,
      },
    ],
  },
  {
    id: 2,
    name: "Yeshi's Traditional Catering",
    location: "Bahir Dar, Haile Gebreselassie Avenue",
    rating: 4.8,
    reviews: 89,
    specialties: ["Tibs", "Shiro", "Coffee Ceremony"],
    price: "280 Birr/person",
    pricePerPerson: 280,
    image: FOOD_IMAGES.tibs,
    category: "holiday",
    phone: "+251 916 345 789",
    email: "yeshi@caterlink.et",
    coverImage: FOOD_IMAGES.default,
    description: "A beloved Bahir Dar caterer specializing in holiday meals and traditional feasts for large events.",
    menuItems: [
      {
        name: "Tibs",
        description: "Sautéed meat with onions, peppers, and Ethiopian spices.",
        price: "400 Birr/platter",
        image: FOOD_IMAGES.tibs,
      },
      {
        name: "Shiro",
        description: "Ground chickpea stew with rich Ethiopian spices.",
        price: "300 Birr/platter",
        image: FOOD_IMAGES.shiro,
      },
    ],
  },
  {
    id: 3,
    name: "Habesha Feast Catering",
    location: "Bahir Dar, Alem Tena",
    rating: 4.7,
    reviews: 124,
    specialties: ["Wedding Platters", "Fasting Food", "Beyaynetu"],
    price: "400 Birr/person",
    pricePerPerson: 400,
    image: FOOD_IMAGES.beyaynetu,
    category: "wedding",
    phone: "+251 911 987 654",
    email: "feast@caterlink.et",
    coverImage: FOOD_IMAGES.default,
    description: "Experienced providers of large wedding and celebration catering in the heart of Bahir Dar.",
    menuItems: [
      {
        name: "Beyaynetu",
        description: "Colorful Ethiopian platter with multiple stews and vegetables.",
        price: "480 Birr/platter",
        image: FOOD_IMAGES.beyaynetu,
      },
      {
        name: "Fasting Feast",
        description: "Vegetarian fasting dishes prepared with traditional spices.",
        price: "360 Birr/platter",
        image: FOOD_IMAGES.beyaynetu,
      },
    ],
  },
  {
    id: 4,
    name: "Fana Bahir Dar Catering",
    location: "Bahir Dar, Mikea Street",
    rating: 4.6,
    reviews: 67,
    specialties: ["Corporate Platters", "Vegetarian Options", "Firfir"],
    price: "320 Birr/person",
    pricePerPerson: 320,
    image: FOOD_IMAGES.firfir,
    category: "corporate",
    phone: "+251 915 678 123",
    email: "fana@caterlink.et",
    coverImage: FOOD_IMAGES.default,
    description: "Reliable Bahir Dar corporate catering with a strong focus on fresh, locally sourced menu items.",
    menuItems: [
      {
        name: "Vegetarian Firfir",
        description: "Spiced shredded injera with hearty vegetarian toppings.",
        price: "340 Birr/platter",
        image: FOOD_IMAGES.firfir,
      },
      {
        name: "Corporate Platter",
        description: "A polished menu for conferences and office events.",
        price: "420 Birr/platter",
        image: FOOD_IMAGES.default,
      },
    ],
  },
  {
    id: 5,
    name: "Selam Traditional Food",
    location: "Bahir Dar, Alem Tena",
    rating: 4.8,
    reviews: 201,
    specialties: ["Gomen", "Misir Wat", "Alicha"],
    price: "290 Birr/person",
    pricePerPerson: 290,
    image: FOOD_IMAGES.misir,
    category: "traditional",
    phone: "+251 914 222 333",
    email: "selam@caterlink.et",
    coverImage: FOOD_IMAGES.default,
    description: "Bahir Dar specialist in traditional Ethiopian platters for weddings, holidays, and family events.",
    menuItems: [
      {
        name: "Gomen",
        description: "Slow-cooked collard greens with mild spices.",
        price: "290 Birr/platter",
        image: FOOD_IMAGES.gomen,
      },
      {
        name: "Misir Wat",
        description: "Red lentil stew with berbere and clarified butter.",
        price: "290 Birr/platter",
        image: FOOD_IMAGES.misir,
      },
    ],
  },
];

const buildProviderFromUser = (user: {
  id: number;
  name?: string;
  email: string;
  phone?: string;
  location?: string;
  category?: string;
  startingPricePerPerson?: number;
  menuItems?: string[];
  imageUrl?: string;
  description?: string;
}): Provider => {
  const pricePerPerson = user.startingPricePerPerson ?? 350;
  const category = user.category ?? "traditional";
  const menuItems = buildMenuItems(user.menuItems, category, pricePerPerson);
  const trimmedImage = String(user.imageUrl || "").trim();
  const fallbackImage = FOOD_IMAGES.default;

  return {
    id: user.id,
    name: user.name || "New Provider",
    location: user.location || "Bahir Dar, Ethiopia",
    rating: 4.5,
    reviews: 0,
    specialties: menuItems.map((item) => item.name),
    price: `${pricePerPerson} Birr/person`,
    pricePerPerson,
    image: trimmedImage || fallbackImage,
    category,
    phone: user.phone || "+251 911 000 000",
    email: user.email,
    coverImage: trimmedImage || fallbackImage,
    description: user.description || `Registered provider offering ${category} catering packages.`,
    menuItems,
    isRegistered: true,
  };
};

/**
 * Merge authoritative backend providers with static demo providers.
 * Backend providers retain their real database IDs; duplicate emails are omitted,
 * and static demo entries whose IDs collide with different backend providers
 * receive unique non-colliding IDs so no legitimate provider is lost or shadowed.
 */
export const mergeProvidersWithoutCollisions = (
  primaryProviders: Provider[],
  fallbackProviders: Provider[]
): Provider[] => {
  const merged: Provider[] = [];
  const usedIds = new Set<number>();
  const seenEmails = new Set<string>();

  for (const provider of primaryProviders) {
    if (usedIds.has(provider.id)) continue;
    usedIds.add(provider.id);
    if (provider.email) {
      seenEmails.add(provider.email.trim().toLowerCase());
    }
    merged.push(provider);
  }

  let nextSyntheticId = Math.max(10000, ...Array.from(usedIds)) + 1;

  for (const fallback of fallbackProviders) {
    const emailKey = String(fallback.email || "").trim().toLowerCase();
    if (emailKey && seenEmails.has(emailKey)) {
      continue;
    }

    let resolvedId = fallback.id;
    if (usedIds.has(resolvedId)) {
      while (usedIds.has(nextSyntheticId)) {
        nextSyntheticId += 1;
      }
      resolvedId = nextSyntheticId;
      nextSyntheticId += 1;
    }

    usedIds.add(resolvedId);
    if (emailKey) {
      seenEmails.add(emailKey);
    }

    merged.push(resolvedId === fallback.id ? fallback : { ...fallback, id: resolvedId });
  }

  return merged;
};

export const getAllProviders = (): Provider[] => {
  try {
    const localProviders = database.getUsersByType('provider').map(buildProviderFromUser);
    return mergeProvidersWithoutCollisions(localProviders, providers);
  } catch (error) {
    console.error('Failed to load providers from database:', error);
    return providers;
  }
};

export const getProviderById = (id: number): Provider | undefined => {
  return getAllProviders().find((provider) => provider.id === id);
};

export const fetchAllProviders = async (): Promise<Provider[]> => {
  try {
    const backendProviders = await getProviders();
    const providerFromBackend = backendProviders.map(buildProviderFromUser);
    return mergeProvidersWithoutCollisions(providerFromBackend, providers);
  } catch (error) {
    console.error('Failed to fetch providers from backend:', error);
    return getAllProviders();
  }
};

export const fetchProviderById = async (id: number): Promise<Provider | undefined> => {
  const allProviders = await fetchAllProviders();
  return allProviders.find((provider) => provider.id === id);
};
