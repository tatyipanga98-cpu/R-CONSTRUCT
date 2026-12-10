try {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.120.0');
  const { createSupabaseRuntime } = await import('./supabase-runtime.js');
  window.RC_RUNTIME = createSupabaseRuntime(window.RC_CONFIG || {}, createClient);
  window.dispatchEvent(new CustomEvent('rc-runtime-ready'));
} catch (error) {
  window.RC_RUNTIME_ERROR = error?.message || 'Impossible de charger le SDK Supabase.';
  window.dispatchEvent(new CustomEvent('rc-runtime-error', { detail: window.RC_RUNTIME_ERROR }));
}
