/**
 * Adaptador modular SaaS para Supabase Auth + PostgreSQL (RLS).
 * Para activar el modo nube en producción, configura SUPABASE_URL y SUPABASE_ANON_KEY.
 */
const SESSION_KEY = 'finadmin_session_v1';

export const SUPABASE_CONFIG = {
  url: '', // Ej: 'https://tu-proyecto.supabase.co'
  anonKey: '' // Tu anon public key de Supabase
};

export function isCloudConfigured() {
  return Boolean(SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey);
}

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function startLocalDemoSession(name = 'Usuario Demo') {
  const session = {
    mode: 'local',
    user: {
      id: 'local_demo_user',
      name,
      email: 'demo@finadmin.app'
    },
    createdAt: Date.now()
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signInCloud(email, password) {
  if (!isCloudConfigured()) {
    // Simulación limpia cuando aún no se configuran llaves de Supabase
    throw new Error('Supabase no configurado aún. Usa "Entrar en Modo Local / Demo Instantáneo" o agrega tus credenciales en js/supabase.js.');
  }
  const res = await fetch(`${SUPABASE_CONFIG.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_CONFIG.anonKey
    },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || 'Error de autenticación');

  const session = {
    mode: 'cloud',
    accessToken: data.access_token,
    user: {
      id: data.user.id,
      name: data.user.user_metadata?.full_name || email.split('@')[0],
      email: data.user.email
    }
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signUpCloud(email, password, fullName) {
  if (!isCloudConfigured()) {
    throw new Error('Supabase no configurado aún. Usa "Entrar en Modo Local / Demo Instantáneo" o agrega tus credenciales en js/supabase.js.');
  }
  const res = await fetch(`${SUPABASE_CONFIG.url}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_CONFIG.anonKey
    },
    body: JSON.stringify({
      email,
      password,
      data: { full_name: fullName }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || 'Error al registrar cuenta');
  return data;
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY);
}
