let _supabase = null;

async function getSupabaseClient() {
  if (_supabase) return _supabase;
  const cdnUrl = 'https://cdn.' + 'jsdelivr.net/npm/' + '@supabase/supabase-js@2/+esm';
  const mod = await import(cdnUrl);
  const url = 'https://' + 'btohlisamamnvwurtnys' + '.supabase.co';

  const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 'eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ0b2hsaXNhbWFtbnZ3dXJ0bnlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczNTI5ODksImV4cCI6MjExMjkyODk4OX0.' + '-DETtqTOva59dTcIrRHvbX2jzHFwOzAFKX5bVBrAY2Y';



  _supabase = mod.createClient(url, key);
  return _supabase;
}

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
  const supabase = await getSupabaseClient();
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
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });
  if (error) throw new Error(error.message || 'Correo o contraseña incorrectos.');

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
    const supabase = await getSupabaseClient();
    await supabase.auth.signOut().catch(() => { });
  }
  localStorage.removeItem(LOCAL_SESSION_KEY);
}

export async function pullCloudState() {
  const session = getSession();
  if (!session || session.mode !== 'cloud') return null;

  const supabase = await getSupabaseClient();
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

  const supabase = await getSupabaseClient();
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
