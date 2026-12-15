const CDN_SUPA = 'https://cdn.' + 'jsdelivr.net/npm/' + '@supabase/supabase-js@2/+esm';
const { createClient } = await import(CDN_SUPA);

const SUPABASE_URL = 'https://' + 'btohlisanamnwurtnys' + '.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_IFtHs0Ouz-LFsmDCRY9pvw_FHc8v2Th';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const LOCAL_SESSION_KEY = 'finadmin_session_v1';

export function getSession() {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function startLocalDemoSession(name = 'Usuario Demo') {
  const session = {
    mode: 'local',
    user: { id: 'local-demo', email: 'demo@finadmin.app', name }
  };
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signUpCloud(email, password, fullName) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName || email.split('@')[0] }
    }
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signInCloud(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });
  if (error) throw new Error('Correo o contraseña incorrectos.');

  const user = data.user;
  const session = {
    mode: 'cloud',
    user: {
      id: user.id,
      email: user.email,
      name: user.user_metadata?.full_name || user.email.split('@')[0]
    }
  };
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signOut() {
  const session = getSession();
  if (session?.mode === 'cloud') {
    await supabase.auth.signOut().catch(() => { });
  }
  localStorage.removeItem(LOCAL_SESSION_KEY);
}

export async function pullCloudState() {
  const session = getSession();
  if (!session || session.mode !== 'cloud') return null;

  const { data, error } = await supabase
    .from('user_finances')
    .select('state_data')
    .eq('user_id', session.user.id)
    .maybeSingle();

  if (error) return null;
  return data?.state_data || null;
}

export async function pushCloudState(stateObj) {
  const session = getSession();
  if (!session || session.mode !== 'cloud') return;

  await supabase
    .from('user_finances')
    .upsert(
      {
        user_id: session.user.id,
        state_data: stateObj,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'user_id' }
    );
}
