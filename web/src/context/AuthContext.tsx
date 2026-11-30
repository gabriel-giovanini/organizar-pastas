import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, type User } from '../api/client.js';

interface AuthContextType {
  user: User | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({} as any);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(api.getUser());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.ensureDemoAuth()
      .then((u) => setUser(u))
      .catch((e) => console.error('Erro na inicialização:', e))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
