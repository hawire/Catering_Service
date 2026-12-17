const rawBase = (import.meta as any).env?.VITE_API_BASE || '/api';
const API_BASE = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase;

export const getStoredToken = (): string | null => {
  return localStorage.getItem('caterlink_token');
};

export const setStoredSession = (user: ApiUser, token?: string) => {
  if (token) {
    localStorage.setItem('caterlink_token', token);
  }
  localStorage.setItem('caterlink_users', JSON.stringify([user]));
};

export const clearStoredSession = () => {
  localStorage.removeItem('caterlink_token');
  localStorage.removeItem('caterlink_users');
};

const request = async <T>(endpoint: string, options: RequestInit = {}): Promise<T> => {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'include',
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `API request failed (${response.status})`;
    try {
      const parsed = JSON.parse(errorText);
      if (parsed.error) errorMessage = parsed.error;
    } catch {
      if (errorText) errorMessage = errorText;
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
};

export interface ApiUser {
  id: number;
  name?: string;
  email: string;
  phone?: string;
  location?: string;
  userType: 'customer' | 'provider' | 'admin';
  category?: string;
  startingPricePerPerson?: number;
  menuItems?: string[];
  imageUrl?: string;
  description?: string;
  createdAt?: string;
  lastLogin?: string;
  isActive?: boolean;
  accountLocked?: boolean;
  loginAttempts?: number;
}

export interface ApiTransaction {
  id: number;
  providerId: number;
  providerName: string;
  customerId?: number;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  customerLocation?: string;
  eventType: string;
  eventDate?: string;
  eventTime?: string;
  guestCount?: number;
  notes?: string;
  amount: number;
  commission: number;
  netAmount: number;
  status: 'completed' | 'pending' | 'cancelled';
  date: string;
}

export interface ApiReview {
  id: number;
  providerId: number;
  customerId?: number;
  customerName: string;
  rating: number;
  comment: string;
  date: string;
}

export interface AuthResponse {
  message: string;
  user: ApiUser;
  token: string;
}

// Authentication Service Functions
export const login = async (credentials: {
  email: string;
  password: string;
  userType?: string;
}): Promise<AuthResponse> => {
  const res = await request<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });
  if (res.user && res.token) {
    setStoredSession(res.user, res.token);
  }
  return res;
};

export const register = async (userData: {
  email: string;
  password: string;
  name?: string;
  phone?: string;
  location?: string;
  category?: string;
  startingPricePerPerson?: number;
  menuItems?: string[];
  description?: string;
  userType: string;
}): Promise<AuthResponse> => {
  const res = await request<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(userData),
  });
  if (res.user && res.token) {
    setStoredSession(res.user, res.token);
  }
  return res;
};

export interface ProviderImageUploadResponse {
  message: string;
  imageUrl: string;
  user: ApiUser;
}

export const uploadProviderImage = async (file: File): Promise<ProviderImageUploadResponse> => {
  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const formData = new FormData();
  formData.append('image', file);

  const response = await fetch(`${API_BASE}/uploads/provider-image`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `Image upload failed (${response.status})`;
    try {
      const parsed = JSON.parse(errorText);
      if (parsed.error) errorMessage = parsed.error;
    } catch {
      if (errorText) errorMessage = errorText;
    }
    throw new Error(errorMessage);
  }

  const data = (await response.json()) as ProviderImageUploadResponse;
  if (data.user) {
    setStoredSession(data.user);
  }
  return data;
};

export const changePassword = async (passwords: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ message: string; user?: ApiUser; token?: string }> => {
  const res = await request<{ message: string; user?: ApiUser; token?: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(passwords),
  });
  if (res.user && res.token) {
    setStoredSession(res.user, res.token);
  }
  return res;
};

export const requestPasswordReset = async (email: string): Promise<{ message: string }> => {
  return request<{ message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
};

export const resetPassword = async (payload: {
  token: string;
  newPassword: string;
}): Promise<{ message: string }> => {
  return request<{ message: string }>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

export const logout = async (): Promise<void> => {
  try {
    await request<{ message: string }>('/auth/logout', {
      method: 'POST',
    });
  } finally {
    clearStoredSession();
  }
};

export const getCurrentUser = async (): Promise<ApiUser> => {
  return request<ApiUser>('/auth/me');
};

// Legacy Compatibility and Domain Functions
export const getUsers = async (userType?: string): Promise<ApiUser[]> => {
  const query = userType ? `?type=${encodeURIComponent(userType)}` : '';
  return request<ApiUser[]>(`/users${query}`);
};

export const getUserByEmail = async (email: string): Promise<ApiUser | null> => {
  // If user is admin, can use /users?email
  try {
    const users = await request<ApiUser[]>(`/users?email=${encodeURIComponent(email)}`);
    return users.length > 0 ? users[0] : null;
  } catch {
    return null;
  }
};

export const createUser = async (userData: Partial<ApiUser> & { userType: string; password?: string }) => {
  // Direct creation uses /auth/register or /users
  if (userData.password) {
    const res = await register({
      email: userData.email!,
      password: userData.password,
      name: userData.name,
      phone: userData.phone,
      location: userData.location,
      category: userData.category,
      startingPricePerPerson: userData.startingPricePerPerson,
      menuItems: userData.menuItems,
      imageUrl: userData.imageUrl,
      description: userData.description,
      userType: userData.userType,
    });
    return res.user;
  }

  return request<ApiUser>('/users', {
    method: 'POST',
    body: JSON.stringify(userData),
  });
};

export const updateUser = async (id: number, updates: Partial<ApiUser>) => {
  return request<ApiUser>(`/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
};

export const getProviders = async (): Promise<ApiUser[]> => {
  return request<ApiUser[]>('/providers');
};

export const getTransactions = async (): Promise<ApiTransaction[]> => {
  return request<ApiTransaction[]>('/transactions');
};

export const createTransaction = async (transactionData: Omit<ApiTransaction, 'id' | 'date'>) => {
  return request<ApiTransaction>('/transactions', {
    method: 'POST',
    body: JSON.stringify(transactionData),
  });
};

export const updateTransactionStatus = async (id: number, status: 'completed' | 'pending' | 'cancelled') => {
  return request<ApiTransaction>(`/transactions/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
};

export const getReviewsByProvider = async (providerId: number): Promise<ApiReview[]> => {
  return request<ApiReview[]>(`/reviews/provider/${providerId}`);
};

export const createReview = async (reviewData: Omit<ApiReview, 'id' | 'date'>) => {
  return request<ApiReview>('/reviews', {
    method: 'POST',
    body: JSON.stringify(reviewData),
  });
};

export const getAdminStats = async () => {
  return request<{
    totalUsers: number;
    customers: number;
    providers: number;
    completedOrders: number;
    revenue: number;
  }>('/admin/stats');
};
